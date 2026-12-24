/**
 * Every test run has its own DNA folder, so no test touches the user's. A service goes on
 * after the run, so each one that a test started is stopped when the run ends.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export default function setup(): () => void {
	const data = mkdtempSync(join(tmpdir(), 'cynapse-gui-dna-data-'))
	process.env.XDG_DATA_HOME = data
	process.env.CYNAPSE_HOME = join(data, 'cynapse')
	return () => {
		stopServices(data)
		rmSync(data, { recursive: true, force: true, maxRetries: 5 })
	}
}

/** A store with a service has a door beside it. */
function stopServices(folder: string): void {
	for (const name of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
		if (!name.endsWith('.door')) continue
		const store = join(folder, name.slice(0, -'.door'.length))
		spawnSync(process.env.DNA_PROGRAM ?? 'dna', ['--store', store, 'service', 'stop'], { stdio: 'ignore' })
	}
}
