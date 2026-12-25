import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'
import { removeTemp, tempDir } from '../testing/temp.js'
import { runLoadTest } from './load.js'

const cli = fileURLToPath(new URL('../cli.ts', import.meta.url))
let dir: string | undefined

afterEach(() => {
	if (dir) removeTemp(dir)
})

it('keeps every entry, each writer in its order, with 10+ concurrent writer processes', {
	timeout: 180_000,
}, async () => {
	dir = tempDir('cynapse-load-')
	const report = await runLoadTest({
		db: join(dir, 'load.dna'),
		writers: 12,
		entriesPerWriter: 50,
		workerCommand: [process.execPath, '--import', 'tsx', cli],
	})
	expect(report).toMatchObject({
		totalEntries: 600,
		allThere: true,
		perWriterOrderKept: true,
		whole: true,
		ok: true,
	})
})
