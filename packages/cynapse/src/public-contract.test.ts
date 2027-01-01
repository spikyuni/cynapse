import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as cliError from './cli-error.js'
import * as cynapse from './index.js'
import { HANDLED_TAG, REMOVED } from './store/dna-store.js'

// The Public contract page is the release's promise to a runtime. Every list on it is
// checked against the source here, so the page cannot drift from what ships.

const SRC = import.meta.dirname
const PAGE = join(SRC, '../../../apps/web/src/content/docs/public-contract.md')

/** The backticked first cell of every table row under `## heading`, up to the next `##`. */
function firstColumn(heading: string): string[] {
	const page = readFileSync(PAGE, 'utf8')
	const start = page.indexOf(`\n## ${heading}\n`)
	if (start < 0) throw new Error(`no "## ${heading}" section on the Public contract page`)
	const end = page.indexOf('\n## ', start + 1)
	const section = page.slice(start, end < 0 ? undefined : end)
	return [...section.matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1] as string)
}

function sourceFiles(dir: string): string[] {
	return readdirSync(dir, { recursive: true, encoding: 'utf8' })
		.filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
		.map((file) => join(dir, file))
}

function sorted(values: Iterable<string>): string[] {
	return [...new Set(values)].sort()
}

describe('the Public contract page', () => {
	it('lists every runtime export of the package', () => {
		expect(sorted(firstColumn('Exports'))).toEqual(sorted(Object.keys(cynapse)))
	})

	it('lists every reserved tag', () => {
		expect(firstColumn('Reserved tags')).toEqual([HANDLED_TAG])
		expect(readFileSync(PAGE, 'utf8')).toContain(REMOVED)
	})

	it('lists every exit code with its value', () => {
		const page = readFileSync(PAGE, 'utf8')
		const documented = Object.fromEntries(
			[...page.matchAll(/^\| `(\d+)` \| `(EXIT_[A-Z_]+)` \|/gm)].map((m) => [m[2], Number(m[1])]),
		)
		const exported = Object.fromEntries(Object.entries(cliError).filter(([name]) => name.startsWith('EXIT_')))
		expect(documented).toEqual(exported)
	})

	it('lists every error code the source raises', () => {
		const raised = sourceFiles(SRC).flatMap((file) =>
			[...readFileSync(file, 'utf8').matchAll(/\bcode: '([a-z_]+)'/g)].map((m) => m[1] as string),
		)
		// `errorCodeFor` gives an uncoded failure one of these two.
		expect(sorted(firstColumn('Error codes'))).toEqual(sorted([...raised, 'usage', 'failure']))
	})

	it('gives every error code a next step of its own, not the generic one', () => {
		const generic = cliError.helpFor(new cliError.CynapseError('boom'))
		for (const code of firstColumn('Error codes').filter((code) => code !== 'failure')) {
			const help = cliError.helpFor(new cliError.CynapseError('boom', { code }))
			expect(help, code).not.toBe(generic)
		}
	})
})
