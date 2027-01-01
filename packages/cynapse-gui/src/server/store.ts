// Opens the store the GUI reads in development: `CYNAPSE_GUI_DB`, else the user's own.
import { existsSync } from 'node:fs'
import { openStore, resolveStorePath } from 'cynapse'
import type { Store } from '../core/model.ts'

export function openGuiStore(env: NodeJS.ProcessEnv = process.env): { store: Store; label: string } {
	const path = env.CYNAPSE_GUI_DB ?? resolveStorePath(env)
	if (!existsSync(path)) {
		throw new Error(
			`no cynapse store at ${path}. Set CYNAPSE_GUI_DB to a path, and seed the example one there with \`pnpm seed\` from the repository root.`,
		)
	}
	return { store: openStore({ path }), label: path }
}
