import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enroll } from '../testing/participants.js'
import { removeTemp, tempDir } from '../testing/temp.js'
import { openStore } from './open.js'
import type { Store } from './types.js'

const openModule = new URL('./open.ts', import.meta.url).href
let dir: string
let alice: string
let bob: string
let store: Store

beforeEach(async () => {
	dir = tempDir('cynapse-changes-')
	store = openStore({ path: join(dir, 'a.dna') })
	;({ alice, bob } = await enroll(store, 'alice', 'bob'))
})

afterEach(async () => {
	await store.close()
	removeTemp(dir)
})

function channel(handle: string) {
	return store.createChannel({ handle, type: 'test.changes', title: handle, author: alice })
}

const handles = (changes: { channels: { handle: string }[] }) => changes.channels.map((c) => c.handle)

/** Everything but the address channels of the participants the tests write as. */
const others = <T extends { handle: string }>(channels: T[]) =>
	channels.filter(({ handle }) => !['alice', 'bob', 'registrar'].includes(handle) && !handle.endsWith('-writer'))

describe('changes', () => {
	it('returns every channel when no token is given, sorted by handle', async () => {
		const b = await channel('b')
		const a = await channel('a')
		const entry = await store.append('b', { author: bob, type: 'test.note' })
		expect(others((await store.changes()).channels)).toEqual([
			{ channelId: a.id, handle: 'a' },
			{ channelId: b.id, handle: 'b', last: entry.id },
		])
	})

	it('returns a token even when the store is empty', async () => {
		const fresh = openStore({ path: join(dir, 'fresh.dna') })
		try {
			const empty = await fresh.changes()
			expect(empty.channels).toEqual([])
			expect((await fresh.changes(empty.token)).channels).toEqual([])
		} finally {
			await fresh.close()
		}
	})

	it('round-trips its token: nothing changed returns no channels and the same token', async () => {
		await channel('a')
		const first = await store.changes()
		expect(await store.changes(first.token)).toEqual({ token: first.token, channels: [] })
	})

	it('returns only the channels that changed after the token', async () => {
		await channel('a')
		const b = await channel('b')
		await channel('c')
		const { token } = await store.changes()
		await store.append('b', { author: bob, type: 'test.note' })
		const last = await store.append('b', { author: bob, type: 'test.note' })
		const next = await store.changes(token)
		expect(next.channels).toEqual([{ channelId: b.id, handle: 'b', last: last.id }])
		expect(next.token).not.toBe(token)
		expect((await store.changes(next.token)).channels).toEqual([])
	})

	it('counts a change that writes no entry', async () => {
		await channel('a')
		const entry = await store.append('a', { author: alice, type: 'test.note' })
		let { token } = await store.changes()
		let handle = 'a'
		const moves: [string, () => Promise<unknown>][] = [
			['member', () => store.addMember('a', bob, 'reviewer', alice)],
			['ref', () => store.addRef('a', 'gh:spikyuni/cynapse#30', alice)],
			['pin', () => store.pin(entry.id, alice)],
			['lifecycle', () => store.setLifecycle('a', 'paused', alice)],
			['view', () => store.defineView('a', 'notes', { types: ['test.note'] }, alice)],
			['tag', () => store.addTags(entry.id, ['x.y'], alice)],
			['untag', () => store.removeTags(entry.id, ['x.y'], alice)],
			['state', () => store.setState('a', { key: 'k', type: 'test.k', status: 'open' }, alice)],
			['retract', () => store.retractEntry(entry.id, alice)],
			['restore', () => store.restoreEntry(entry.id, alice)],
			['erase', () => store.eraseEntry(entry.id, alice)],
			[
				'rename',
				async () => {
					await store.renameChannel('a', 'a2', alice)
					handle = 'a2'
				},
			],
		]
		for (const [name, move] of moves) {
			await move()
			const next = await store.changes(token)
			expect({ name, handles: handles(next) }).toEqual({ name, handles: [handle] })
			token = next.token
		}
	})

	it('does not count a retried append, which writes nothing', async () => {
		await channel('a')
		const write = { key: 'k', author: alice, type: 'test.note' }
		await store.append('a', write)
		const { token } = await store.changes()
		await store.append('a', write)
		expect(await store.changes(token)).toEqual({ token, channels: [] })
	})

	it('does not count reading, which appends no entry', async () => {
		await channel('a')
		await store.append('a', { author: alice, type: 'test.note' })
		const { token } = await store.changes()
		await store.markRead('a', bob)
		expect((await store.changes(token)).channels).toEqual([])
	})

	it('rejects a token from another store', async () => {
		await channel('a')
		const other = openStore({ path: join(dir, 'other.dna') })
		try {
			const foreign = (await other.changes()).token
			await expect(store.changes(foreign)).rejects.toMatchObject({ code: 'foreign_token' })
		} finally {
			await other.close()
		}
	})

	it('rejects a token it cannot read', async () => {
		const { token } = await store.changes()
		for (const bad of ['', '12', 'cyn2.not-base64!', token.slice(0, -2)]) {
			await expect(store.changes(bad), bad).rejects.toMatchObject({ code: 'invalid_token' })
		}
	})

	it('keeps the token opaque: it does not spell the point', async () => {
		await channel('a')
		const { token } = await store.changes()
		expect(token).not.toMatch(/\d\/\d/)
		expect(token.startsWith('cyn2.')).toBe(true)
	})
})

/**
 * One writer, in its own process: waits for the go file, then appends to its own channel
 * and to a shared one.
 */
const worker = `
import { existsSync } from 'node:fs'
const [path, go, handle, writer, count] = process.argv.slice(1)
const { openStore } = await import(${JSON.stringify(openModule)})
const store = openStore({ path })
process.stdout.write('ready\\n')
const pause = new Int32Array(new SharedArrayBuffer(4))
while (!existsSync(go)) Atomics.wait(pause, 0, 0, 1)
for (let i = 0; i < Number(count); i++) {
	await store.append(i % 2 ? 'shared' : handle, { author: writer, type: 'test.tick' })
}
await store.close()
process.stdout.write('done')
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
	const done = new Promise<void>((resolve, reject) => {
		child.on('error', reject)
		child.on('close', (code) => {
			if (code === 0) resolve()
			else reject(new Error(`worker exited ${code}: ${`${stdout}\n${stderr}`.trim()}`))
		})
	})
	return { ready, done }
}

it('never loses a change across concurrent writer processes', { timeout: 120_000 }, async () => {
	const path = join(dir, 'a.dna')
	const go = join(dir, 'go')
	const writers = ['w0', 'w1', 'w2', 'w3', 'w4', 'w5']
	for (const handle of ['shared', ...writers]) await channel(handle)
	const ids = await enroll(store, ...writers.map((handle) => `${handle}-writer`))
	let { token } = await store.changes()

	const workers = writers.map((handle) => startWorker([path, go, handle, ids[`${handle}-writer`] as string, '30']))
	await Promise.all(workers.map((w) => w.ready))
	writeFileSync(go, '')

	// Poll while they write, the way a runtime would, and keep the newest entry seen per channel.
	const seen = new Map<string, string | undefined>()
	const poll = async () => {
		const next = await store.changes(token)
		for (const c of next.channels) seen.set(c.handle, c.last)
		token = next.token
	}
	let finished = false
	const all = Promise.all(workers.map((w) => w.done)).finally(() => {
		finished = true
	})
	while (!finished) {
		await poll()
		await new Promise((resolve) => setTimeout(resolve, 5))
	}
	await all
	await poll()

	const channels = others(await store.listChannels())
	expect(channels.reduce((sum, c) => sum + c.stats.entries, 0)).toBe(writers.length * 30)
	expect(Object.fromEntries(seen)).toEqual(Object.fromEntries(channels.map((c) => [c.handle, c.stats.last])))
})
