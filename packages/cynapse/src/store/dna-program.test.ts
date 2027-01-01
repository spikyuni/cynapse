import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { helpFor } from '../cli-error.js'
import { removeTemp, tempDir } from '../testing/temp.js'
import { openStore } from './open.js'

let dir: string

beforeEach(() => {
	dir = tempDir('cynapse-program-')
})

afterEach(() => {
	removeTemp(dir)
})

const failure = (program: string) =>
	openStore({ path: join(dir, 'a.dna'), program })
		.listChannels()
		.then(
			() => {
				throw new Error('expected a failure')
			},
			(error: unknown) => error as { code: string },
		)

describe('the dna program', () => {
	it('fails with no_dna and the command that installs it, when it is missing', async () => {
		const error = await failure(join(dir, 'nothing'))
		expect(error.code).toBe('no_dna')
		expect(helpFor(error)).toContain('install.sh | sh')
	})

	it('fails with dna_too_old and the command that updates it', async () => {
		const old = join(dir, 'old-dna')
		// A program from before a service told its number.
		writeFileSync(old, '#!/bin/sh\necho \'{"port":1,"key":"k","oldest_program":1}\'\n')
		chmodSync(old, 0o755)
		const error = await failure(old)
		expect(error.code).toBe('dna_too_old')
		expect(helpFor(error)).toContain('dna update')
	})
})
