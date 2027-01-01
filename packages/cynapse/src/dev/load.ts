import { spawn } from 'node:child_process'
import { Network } from '../store/network.js'
import { openStore } from '../store/open.js'

export interface WorkerResult {
	writer: string
	appended: number
	/** Milliseconds per append, in the order written. */
	latencies: number[]
}

/**
 * One load-test writer: appends `count` entries to `channel`, one write at a time, the way
 * separate CLI invocations would.
 */
export async function runLoadWorker(options: {
	db: string
	channel: string
	/** A registered participant's id. */
	writer: string
	count: number
}): Promise<WorkerResult> {
	const store = openStore({ path: options.db })
	const latencies: number[] = []
	try {
		for (let i = 0; i < options.count; i++) {
			const start = performance.now()
			await store.append(options.channel, {
				author: options.writer,
				type: 'load.tick',
				data: { writer: options.writer, i },
			})
			latencies.push(performance.now() - start)
		}
	} finally {
		await store.close()
	}
	return { writer: options.writer, appended: latencies.length, latencies }
}

export interface LoadReport {
	writers: number
	entriesPerWriter: number
	totalEntries: number
	elapsedMs: number
	entriesPerSecond: number
	latencyMs: { p50: number; p95: number; p99: number; max: number }
	allThere: boolean
	perWriterOrderKept: boolean
	/** What `dna store check` says of the store. */
	whole: boolean
	ok: boolean
}

/**
 * Starts `writers` separate processes that all append to one channel at once, then checks
 * that every entry is there once, each writer's in its own order, and that the store is whole.
 *
 * `workerCommand` launches the CLI; the worker is `dev load-worker`.
 */
export async function runLoadTest(options: {
	db: string
	writers: number
	entriesPerWriter: number
	workerCommand: string[]
}): Promise<LoadReport> {
	const channel = 'load-test'
	const setup = openStore({ path: options.db })
	const registrar = await setup.registerParticipant({ key: 'load:registrar', kind: 'service', name: 'load' })
	const load = registrar.participant.id
	const writers: string[] = []
	for (let i = 0; i < options.writers; i++) {
		const name = `w${String(i).padStart(2, '0')}`
		const input = { key: `load:${name}`, kind: 'agent', name, registeredBy: load } as const
		writers.push((await setup.registerParticipant(input)).participant.id)
	}
	await setup.createChannel({ handle: channel, type: 'load.test', title: 'Concurrent writers', author: load })

	const [command, ...baseArgs] = options.workerCommand as [string, ...string[]]
	const started = performance.now()
	const results = await Promise.all(
		writers.map((writer) =>
			runProcess(command, [
				...baseArgs,
				'dev',
				'load-worker',
				'--db',
				options.db,
				'--channel',
				channel,
				'--writer',
				writer,
				'--count',
				String(options.entriesPerWriter),
			]).then((stdout) => JSON.parse(stdout) as WorkerResult),
		),
	)
	const elapsedMs = performance.now() - started

	const entries = await setup.entries(channel)
	await setup.close()
	const perWriterOrderKept = results.every((result) => {
		const mine = entries.filter((e) => e.author === result.writer).map((e) => e.data?.i as number)
		return mine.length === result.appended && mine.every((n, i) => n === i)
	})
	const { whole } = await new Network({ path: options.db }).ask({ do: 'check' })
	const latencies = results.flatMap((r) => r.latencies).sort((a, b) => a - b)
	const at = (p: number) => round(latencies[Math.min(latencies.length - 1, Math.floor(p * latencies.length))] ?? 0)
	const totalEntries = entries.length
	const allThere =
		totalEntries === options.writers * options.entriesPerWriter &&
		new Set(entries.map((e) => e.id)).size === totalEntries
	return {
		writers: options.writers,
		entriesPerWriter: options.entriesPerWriter,
		totalEntries,
		elapsedMs: round(elapsedMs),
		entriesPerSecond: round((totalEntries / elapsedMs) * 1000),
		latencyMs: { p50: at(0.5), p95: at(0.95), p99: at(0.99), max: round(latencies.at(-1) ?? 0) },
		allThere,
		perWriterOrderKept,
		whole,
		ok: allThere && perWriterOrderKept && whole,
	}
}

function runProcess(command: string, args: string[]): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
		let stdout = ''
		let stderr = ''
		child.stdout.on('data', (chunk) => {
			stdout += chunk
		})
		child.stderr.on('data', (chunk) => {
			stderr += chunk
		})
		child.on('error', reject)
		child.on('close', (code) => {
			if (code === 0) resolve(stdout)
			// The CLI reports its own errors on stdout; stderr carries anything else that broke.
			else reject(new Error(`load worker exited ${code}: ${`${stdout}\n${stderr}`.trim()}`))
		})
	})
}

function round(n: number): number {
	return Math.round(n * 100) / 100
}
