/**
 * Temporary folders for stores. A DNA service goes on after its store's folder is gone, so
 * each is stopped before the folder is removed.
 */
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stopService } from '../store/network.js'

export function tempDir(prefix: string): string {
	return mkdtempSync(join(tmpdir(), prefix))
}

export function removeTemp(dir: string): void {
	for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
		// A store with a service has a door beside it.
		if (name.endsWith('.door')) stopService(join(dir, name.slice(0, -'.door'.length)))
	}
	rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
