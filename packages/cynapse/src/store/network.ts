/**
 * cynapse's use of DNA: the connection, the errors a caller can act on, and the words cynapse
 * writes its things with (ADR-0015). Only `src/store/` talks to DNA.
 */

import { spawnSync } from 'node:child_process'
import { type Answers, type Asked, type Dna, DnaError, dna, type Id, type Requests } from '@cyberuni/dna'
import { CynapseError } from '../cli-error.js'

export type { Id }

export const INSTALL_DNA = 'curl -fsSL https://cyberuni.github.io/dna/install.sh | sh'

/** The view cynapse records in. What is recorded in it is in it, whoever wrote it. */
const VIEW = 'cynapse'
/** Who cynapse captures as. DNA looks a name up, so it is one that nothing else in the store has. */
const SELF = 'cynapse:self'

/**
 * How every question is asked: of what is in cynapse's view, so what the user keeps elsewhere in
 * the store is left out. This is the one place that says so.
 */
export const ASKED: Asked = { view: VIEW }

const ROOT_ALIAS = 'cynapse:words:1'

/** Fields that hold one value: the newest fact wins. */
const SINGLE = ['info', 'handle', 'status', 'owner', 'lifecycle', 'data', 'refs'] as const
/** Fields that hold many values at once, which DNA has to be told. */
const MANY = ['alias', 'subject_key', 'member', 'ref', 'pin', 'view', 'state', 'tag'] as const
const ROLES = ['channel', 'entry_type', 'author', 'thread', 'anchor', 'retracted', 'follower'] as const
const SETS = ['channels', 'participants'] as const

type OwnWord = (typeof SINGLE)[number] | (typeof MANY)[number] | (typeof ROLES)[number] | (typeof SETS)[number]

/** The identity of each of cynapse's own datums in this store. */
export type Words = Record<OwnWord, Id>

/** Refusals a caller handles itself. Every other one is turned into a CynapseError. */
const HANDLED = new Set(['already-there', 'another-store', 'not-an-identity', 'name-in-use', 'no-datum', 'not-held'])

export interface NetworkOptions {
	/** The store file. */
	path: string
	/** The `dna` program; defaults to `$DNA_PROGRAM`, else `dna` on the PATH. */
	program?: string
}

export class Network {
	readonly path: string
	readonly #dna: Dna
	#booted: Promise<{ words: Words; self: Id }> | undefined
	#closed = false

	constructor(options: NetworkOptions) {
		this.path = options.path
		this.#dna = dna({ store: options.path, ...(options.program ? { program: options.program } : {}) })
	}

	/** Records datums in cynapse's view. */
	capture(request: Omit<Requests['capture'], 'view' | 'fixed_view'>): Promise<Answers['capture']> {
		return this.ask({ do: 'capture', view: VIEW, ...request })
	}

	async ask<A extends keyof Requests>(request: { do: A } & Requests[A], how?: { wait?: number }): Promise<Answers[A]> {
		if (this.#closed) throw new CynapseError(`the store ${this.path} is closed`, { code: 'storage' })
		try {
			return await this.#dna.ask<A>(request, how)
		} catch (error) {
			if (error instanceof DnaError && HANDLED.has(error.cause)) throw error
			throw toCynapseError(error, this.path)
		}
	}

	close(): void {
		this.#closed = true
	}

	/** cynapse's words, and the person cynapse itself captures as. Set up on the first use of a store. */
	boot(): Promise<{ words: Words; self: Id }> {
		this.#booted ??= this.#setUp().catch((error) => {
			this.#booted = undefined
			throw error
		})
		return this.#booted
	}

	async #setUp(): Promise<{ words: Words; self: Id }> {
		let found = await this.#view()
		if (!found) {
			try {
				await this.ask({ do: 'new-view', name: VIEW, by: SELF, include: [SELF] })
			} catch (error) {
				// Another process made it first, in one capture, so it is there whole.
				if (!isRefusal(error, 'name-in-use')) throw error
			}
			found = await this.#view()
		}
		if (!found) throw new CynapseError(`the store ${this.path} has no cynapse view`, { code: 'storage' })
		const { view, self } = found
		return { words: await this.#words(view, self), self }
	}

	/** cynapse's view, and who made it, which is cynapse itself: what a view includes can change. */
	async #view(): Promise<{ view: Id; self: Id } | undefined> {
		const own = (await this.ask({ do: 'views' })).views.find((one) => one.name === VIEW)
		if (!own) return undefined
		const { view, recording } = await this.ask({ do: 'view', view: own.id })
		return recording ? { view, self: recording.by } : undefined
	}

	/** The words are members of one set, whose alias says that they were captured. */
	async #words(view: Id, self: Id): Promise<Words> {
		let [root] = (await this.ask({ do: 'alias', alias: ROOT_ALIAS, asked: ASKED })).datums
		if (!root) {
			const names = [...SINGLE, ...MANY, ...ROLES, ...SETS]
			try {
				const { keys } = await this.capture({
					by: self,
					unless: [{ do: 'alias', alias: ROOT_ALIAS, asked: ASKED }],
					datums: [
						{ key: 'root' },
						{ key: 'root-alias', content: ROOT_ALIAS },
						{ connects: { alias: '#root-alias', of: '#root' } },
						...names.flatMap((name) => [
							{ key: name, content: name },
							{ connects: { member: `#${name}`, set: '#root' } },
						]),
						...MANY.map((name) => ({
							connects: { view, reads: `#${name}`, by_rule: 'dna:every' },
						})),
					],
				})
				root = keys.root as Id
			} catch (error) {
				if (!isRefusal(error, 'already-there')) throw error
				root = error.found?.[0] as Id
			}
		}
		const { sets } = await this.ask({ do: 'members', set: root as Id, asked: ASKED })
		return Object.fromEntries((sets[0]?.members ?? []).map((word) => [String(word.content), word.id])) as Words
	}
}

/**
 * Stops the service that holds a store, before its files are removed: a service goes on after
 * they are gone. DNA's client has no request for this, so it asks the program.
 */
export function stopService(path: string, program = process.env.DNA_PROGRAM ?? 'dna'): void {
	// With no `dna`, or no service, there is nothing to stop.
	spawnSync(program, ['--store', path, 'service', 'stop'])
}

export function isRefusal(error: unknown, cause: DnaError['cause']): error is DnaError {
	return error instanceof DnaError && error.cause === cause
}

function toCynapseError(error: unknown, path: string): unknown {
	if (!(error instanceof DnaError)) return error
	switch (error.cause) {
		case 'no-dna':
			return new CynapseError(error.message, {
				code: 'no_dna',
				help: `install DNA: ${INSTALL_DNA}`,
				cause: undefined,
			})
		case 'dna-too-old':
			return new CynapseError(error.message, { code: 'dna_too_old', help: 'update DNA: dna update' })
		case 'program-too-old':
			return new CynapseError(error.message, {
				code: 'cynapse_too_old',
				help: 'update cynapse: npm install -g cynapse@latest',
			})
		case 'not-reached':
		case 'result-not-known':
			return new CynapseError(error.message, {
				code: 'busy',
				help: 'look whether the write landed, then run the command again',
			})
		default:
			return new CynapseError(`DNA refused (${error.cause}) on ${path}: ${error.message}`, { code: 'storage' })
	}
}
