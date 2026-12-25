import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { DnaStore } from './dna-store.js'
import type { Store } from './types.js'

/**
 * The user's DNA store, found as `dna` finds it: `$DNA_STORE`, else `dna/store.dna` in
 * `$XDG_DATA_HOME`, which defaults to `~/.local/share`. cynapse is one instance in it.
 */
export function resolveStorePath(env: NodeJS.ProcessEnv = process.env): string {
	return env.DNA_STORE || join(env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'dna', 'store.dna')
}

export interface OpenStoreOptions {
	/** The DNA store file; defaults to `resolveStorePath()`. */
	path?: string
	/** The `dna` program; defaults to `$DNA_PROGRAM`, else `dna` on the PATH. */
	program?: string
}

/** Opens a store. Nothing is read or written until the first call. */
export function openStore(options: OpenStoreOptions = {}): Store {
	const path = options.path ?? resolveStorePath()
	mkdirSync(dirname(path), { recursive: true })
	return new DnaStore({ path, program: options.program })
}
