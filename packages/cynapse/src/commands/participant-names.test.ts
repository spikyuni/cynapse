import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setOutputFormat } from '../output.js'
import { createProgram } from '../program.js'
import { removeTemp, tempDir } from '../testing/temp.js'

// Text output shows a participant's name, not the id; --json keeps ids and adds nothing (#82).

let dir: string
let db: string
let log: { mock: { calls: unknown[][] }; mockClear(): void }
let legion: string
let ann: string
let bob: string

beforeEach(async () => {
	dir = tempDir('cynapse-names-')
	db = join(dir, 'test.dna')
	log = vi.spyOn(console, 'log').mockImplementation(() => {})
	legion = (await json('participant', 'register', 'legion:self', '--kind', 'service', '--name', 'legion', '--self'))
		.participant.id
	ann = await register('ann')
	bob = await register('bob')
})

afterEach(() => {
	setOutputFormat('text')
	vi.restoreAllMocks()
	removeTemp(dir)
})

async function run(...args: string[]): Promise<string> {
	log.mockClear()
	setOutputFormat('text')
	await createProgram('0.0.0').parseAsync(['node', 'cynapse', '--db', db, ...args])
	return log.mock.calls.map((call: unknown[]) => String(call[0])).join('\n')
}

const json = async (...args: string[]): Promise<any> => JSON.parse(await run('--json', ...args))

async function register(name: string, key = name): Promise<string> {
	const args = ['--kind', 'agent', '--name', name]
	return (await json('--as', legion, 'participant', 'register', `legion:${key}`, ...args)).participant.id
}

/** An address channel of bob's, with a question of ann's that waits for bob. */
async function world() {
	await run(
		...['--as', 'ann', 'channel', 'create', 'desk', '--type', 't.desk', '--title', 'Desk'],
		...['--kind', 'address', '--owner', 'bob', '--member', 'ann:asker'],
	)
	const append = ['--as', 'ann', 'entry', 'append', 'desk', '--type', 't.q', '--body', 'q?']
	return (await json(...append, '--awaits', 'bob', '--mention', 'bob')).id as string
}

describe('text output', () => {
	it('names the author, and who is awaited and mentioned', async () => {
		const id = await world()
		expect(await run('entry', 'list', 'desk')).toContain('  ann  t.q')
		const shown = await run('entry', 'show', id)
		expect(shown).toContain('by ann\n')
		expect(shown).toContain('awaits: bob\n')
		expect(shown).toContain('mentions: bob\n')
		expect(await run('--as', 'bob', 'awaiting')).toContain('  ann  t.q')
		expect(await run('--as', 'bob', 'entry', 'wait', id, '--timeout', '0').catch(() => '')).not.toContain(ann)
	})

	it('names who edited, retracted and erased', async () => {
		const id = await world()
		await run('--as', 'bob', 'entry', 'edit', id, '--body', 'q2?')
		expect(await run('entry', 'show', id)).toContain('edited: by bob at ')
		await run('--as', 'bob', 'entry', 'delete', id)
		expect(await run('entry', 'show', id)).toContain('(retracted by bob)')
		expect(await run('entry', 'list', 'desk', '--include-deleted')).toContain('(retracted by bob)')
		await run('--as', 'bob', 'entry', 'delete', id, '--erase')
		expect(await run('entry', 'show', id)).toContain('(erased by bob)')
	})

	it('names the owner, the members and whom state waits on', async () => {
		const id = await world()
		await run('--as', 'ann', 'channel', 'pin', id)
		const set = ['--as', 'ann', 'state', 'set', 'desk', 'k', '--type', 't.ask', '--status', 'open']
		expect(await run(...set, '--participant', 'bob')).toContain('→ bob')
		const shown = await run('channel', 'show', 'desk')
		expect(shown).toContain('address of bob\n')
		expect(shown).toContain('members: bob (owner), ann (asker)')
		expect(shown).toContain('→ bob')
		expect(shown).toContain('  ann  t.q')
		expect(shown).not.toContain(`${ann} (`)
		expect(await run('state', 'list')).toContain('→ bob')
		expect(await run('--as', 'bob', 'read', 'desk')).toContain('bob has read desk')
		expect(await run('--as', 'bob', 'channel', 'owner', 'desk', 'ann')).toContain('is now owned by ann')
	})

	it('names the registrar', async () => {
		expect(await run('participant', 'list')).toContain(`${ann}  agent  ann  active  registered by legion`)
		expect(await run('participant', 'resolve', 'ann')).toContain('registered by legion')
	})

	it('names the owner in a refusal', async () => {
		const id = await world()
		await expect(run('--as', 'ann', 'tag', id, 'cynapse.handled')).rejects.toThrow("the channel's owner, bob, may")
	})

	it('adds the id where two active participants share the name, and drops it when one retires', async () => {
		const id = await world()
		const other = await register('ann', 'ann2')
		expect(await run('entry', 'show', id)).toContain(`by ann (${ann})\n`)
		await run('--as', 'legion', 'participant', 'retire', other)
		expect(await run('entry', 'show', id)).toContain('by ann\n')
	})
})

describe('--json output', () => {
	it('keeps ids and adds nothing', async () => {
		const id = await world()
		const shown = await json('entry', 'show', id)
		expect(shown).toMatchObject({ author: ann, awaits: [bob], mentions: [bob] })
		expect(Object.keys(shown).filter((key) => /name/i.test(key))).toEqual([])
		const { channel } = await json('channel', 'show', 'desk')
		expect(channel.owner).toBe(bob)
		expect(channel.members.map((m: any) => m.participant).sort()).toEqual([ann, bob].sort())
	})
})
