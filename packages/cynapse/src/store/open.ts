import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { DnaStore } from './dna-store.js'
import type { Store } from './types.js'

/** `$CYNAPSE_HOME/cynapse.dna`, where `CYNAPSE_HOME` defaults to `~/.cynapse`. */
export function resolveStorePath(env: NodeJS.ProcessEnv = process.env): string {
	return join(env.CYNAPSE_HOME || join(homedir(), '.cynapse'), 'cynapse.dna')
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
