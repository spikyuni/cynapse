// Seeds the example world into the store the GUI reads in development, `CYNAPSE_GUI_DB`:
// `CYNAPSE_GUI_DB=/tmp/demo.dna pnpm seed --reset` rebuilds it. Extra arguments pass through.
// Without it, `cynapse dev seed` refuses, as the example does not go into the user's own store.
import { spawnSync } from 'node:child_process'

// biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a turbo task
const db = process.env.CYNAPSE_GUI_DB ? ['--db', process.env.CYNAPSE_GUI_DB] : []
const { status } = spawnSync('pnpm', ['cynapse', 'dev', ...db, 'dev', 'seed', ...process.argv.slice(2)], {
	stdio: 'inherit',
	shell: process.platform === 'win32',
})
process.exit(status ?? 1)
