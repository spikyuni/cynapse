/**
 * Temporary folders for stores. A DNA service goes on after its store's folder is gone, so
 * each is stopped before the folder is removed.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function tempDir(prefix: string): string {
	return mkdtempSync(join(tmpdir(), prefix))
}

export function removeTemp(dir: string): void {
	for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
		if (name.endsWith('.door')) stopService(join(dir, name))
	}
	rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}

/** The door of a store names the process of its service. */
function stopService(door: string): void {
	try {
		process.kill((JSON.parse(readFileSync(door, 'utf8')) as { process: number }).process)
	} catch {
		// It already stopped.
	}
}
