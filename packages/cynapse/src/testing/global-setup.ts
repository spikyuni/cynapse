/**
 * Every test run has its own DNA folder, so no test touches the user's: DNA keeps its
 * services listed under `$XDG_DATA_HOME/dna`. The services that tests start are stopped
 * when the run ends.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { INSTALL_DNA } from '../store/network.js'

export default function setup(): () => void {
	// The tests run against a real `dna`. Without one the run fails here, rather than skipping.
	const program = process.env.DNA_PROGRAM ?? 'dna'
	if (spawnSync(program, ['--version']).error) {
		throw new Error(`these tests need the dna program, and \`${program}\` was not found: ${INSTALL_DNA}`)
	}
	const data = mkdtempSync(join(tmpdir(), 'cynapse-dna-data-'))
	process.env.XDG_DATA_HOME = data
	process.env.CYNAPSE_HOME = join(data, 'cynapse')
	return () => {
		stopServices(join(data, 'dna', 'services'))
		rmSync(data, { recursive: true, force: true, maxRetries: 5 })
	}
}

function stopServices(folder: string): void {
	for (const name of list(folder)) {
		try {
			const listed = JSON.parse(readFileSync(join(folder, name), 'utf8')) as { Unix: number[] }
			const store = Buffer.from(listed.Unix).toString()
			process.kill((JSON.parse(readFileSync(`${store}.door`, 'utf8')) as { process: number }).process)
		} catch {
			// The service already stopped, or its store went with its test.
		}
	}
}

function list(folder: string): string[] {
	try {
		return readdirSync(folder)
	} catch {
		return []
	}
}
