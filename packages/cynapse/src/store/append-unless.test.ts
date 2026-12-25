import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { enroll } from '../testing/participants.js'
import { removeTemp, tempDir } from '../testing/temp.js'
import { openStore } from './open.js'

const openModule = new URL('./open.ts', import.meta.url).href
let dir: string | undefined

afterEach(() => {
	if (dir) removeTemp(dir)
})

/**
 * One racing writer, in its own process: says it is ready, waits for the go file, then
 * tries to rule on every decision, the way separate GUI or CLI processes would.
 */
const worker = `
import { existsSync } from 'node:fs'
const [path, go, writer, ruling, ...decisions] = process.argv.slice(1)
const { openStore } = await import(${JSON.stringify(openModule)})
const store = openStore({ path })
process.stdout.write('ready\\n')
const pause = new Int32Array(new SharedArrayBuffer(4))
while (!existsSync(go)) Atomics.wait(pause, 0, 0, 1)
let won = 0
for (const id of decisions) {
	const result = await store.appendUnless(
		'rulings',
		{ author: writer, type: 'sdd.' + ruling, parent: id, body: writer },
		{ parent: id, types: ['sdd.ratify', 'sdd.override'] },
	)
	if (result.appended) won++
}
await store.close()
process.stdout.write(JSON.stringify({ writer, won }) + '\\n')
`

function startWorker(args: string[]) {
	const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', worker, ...args], {
		stdio: ['ignore', 'pipe', 'pipe'],
	})
	let stdout = ''
	let stderr = ''
	let onReady: () => void
	const ready = new Promise<void>((resolve) => {
		onReady = resolve
	})
	child.stdout.on('data', (chunk) => {
		stdout += chunk
		if (stdout.startsWith('ready\n')) onReady()
	})
	child.stderr.on('data', (chunk) => {
		stderr += chunk
	})
	const done = new Promise<{ writer: string; won: number }>((resolve, reject) => {
		child.on('error', reject)
		child.on('close', (code) => {
			if (code === 0) resolve(JSON.parse(stdout.slice('ready\n'.length)))
			else reject(new Error(`worker exited ${code}: ${`${stdout}\n${stderr}`.trim()}`))
		})
	})
	return { ready, done }
}

it('lands at most one ruling per decision across concurrent writer processes', { timeout: 180_000 }, async () => {
	dir = tempDir('cynapse-race-')
	const path = join(dir, 'a.dna')
	const go = join(dir, 'go')
	const store = openStore({ path })
	try {
		const names = ['w0', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7'] as const
		const ids = await enroll(store, 'agent', ...names)
		const { agent } = ids
		await store.createChannel({ handle: 'rulings', type: 'test.race', title: 'Racing rulings', author: agent })
		const decisions: string[] = []
		for (let i = 0; i < 40; i++) {
			decisions.push((await store.append('rulings', { author: agent, type: 'sdd.decision', body: `d${i}` })).id)
		}

		const workers = names.map((name, i) =>
			startWorker([path, go, ids[name], i % 2 ? 'override' : 'ratify', ...decisions]),
		)
		await Promise.all(workers.map((w) => w.ready))
		writeFileSync(go, '')
		const results = await Promise.all(workers.map((w) => w.done))

		const rulings = await store.entries('rulings', { types: ['sdd.ratify', 'sdd.override'] })
		const perDecision = decisions.map((id) => rulings.filter((r) => r.parent === id).length)
		expect(perDecision).toEqual(decisions.map(() => 1))
		expect(results.reduce((sum, r) => sum + r.won, 0)).toBe(decisions.length)
	} finally {
		await store.close()
	}
})
