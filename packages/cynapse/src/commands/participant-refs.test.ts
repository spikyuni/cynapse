import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setOutputFormat } from '../output.js'
import { createProgram } from '../program.js'
import { removeTemp, tempDir } from '../testing/temp.js'

// A participant given to any command is an exact id, else the one active participant of that name.

let dir: string
let db: string
let log: { mock: { calls: unknown[][] }; mockClear(): void }
let legion: string
let ann: string
let bob: string

beforeEach(async () => {
	dir = tempDir('cynapse-refs-')
	db = join(dir, 'test.dna')
	log = vi.spyOn(console, 'log').mockImplementation(() => {})
	legion = (await json('participant', 'register', 'legion:self', '--kind', 'service', '--name', 'legion', '--self'))
		.participant.id
	ann = await register('ann')
	bob = await register('bob')
	await json('--as', 'ann', 'channel', 'create', 'auth', '--type', 't.work', '--title', 'Auth')
})

afterEach(() => {
	delete process.env.CYNAPSE_PARTICIPANT
	setOutputFormat('text')
	vi.restoreAllMocks()
	removeTemp(dir)
})

async function json(...args: string[]): Promise<any> {
	log.mockClear()
	setOutputFormat('json')
	await createProgram('0.0.0').parseAsync(['node', 'cynapse', '--db', db, '--json', ...args])
	return JSON.parse(log.mock.calls.map((call: unknown[]) => String(call[0])).join('\n'))
}

async function register(name: string, key = name): Promise<string> {
	const args = ['--kind', 'agent', '--name', name]
	return (await json('--as', legion, 'participant', 'register', `legion:${key}`, ...args)).participant.id
}

const everyone = async () => (await json('participant', 'list')).items.map((p: any) => p.id)
const append = (...extra: string[]) => json('entry', 'append', 'auth', '--type', 't.note', '--body', 'x', ...extra)

describe('naming a participant', () => {
	it('takes a name for --as and $CYNAPSE_PARTICIPANT, and acts as that participant', async () => {
		expect((await append('--as', 'ann')).author).toBe(ann)
		process.env.CYNAPSE_PARTICIPANT = 'bob'
		expect((await append()).author).toBe(bob)
		expect((await json('unread')).count).toBe(0)
	})

	it('takes an exact id', async () => {
		expect((await append('--as', ann)).author).toBe(ann)
	})

	it('takes a name wherever a command takes a participant, and keeps the ids', async () => {
		const sent = await append('--as', 'ann', '--awaits', 'bob', '--mention', 'bob')
		expect(sent).toMatchObject({ awaits: [bob], mentions: [bob] })

		const made = await json(
			...['--as', 'ann', 'channel', 'create', 'repo', '--type', 't.repo', '--title', 'Repo'],
			...['--kind', 'address', '--owner', 'ann', '--member', 'bob:reviewer'],
		)
		expect(made.owner).toBe(ann)
		expect(made.members.map((m: any) => m.participant).sort()).toEqual([ann, bob].sort())
		expect((await json('--as', 'ann', 'channel', 'owner', 'repo', 'bob')).owner).toBe(bob)

		expect((await json('entry', 'list', 'auth', '--author', 'ann')).count).toBe(1)
		expect((await json('entry', 'list', 'auth', '--exclude-author', 'ann')).count).toBe(0)
		expect((await json('--as', 'bob', 'entry', 'list', 'auth', '--unread')).count).toBe(1)
		expect((await json('--as', 'bob', 'awaiting')).count).toBe(1)
		expect((await json('--as', 'bob', 'read', 'auth')).participant).toBe(bob)

		const state = ['state', 'set', 'auth', 'k', '--type', 't.ask', '--status', 'open', '--participant', 'bob']
		expect((await json('--as', 'ann', ...state)).participant).toBe(bob)
		expect((await json('state', 'list', '--participant', 'bob')).count).toBe(1)
		expect((await json('participant', 'list', '--registered-by', 'legion')).count).toBe(3)

		await json('--as', 'ann', 'channel', 'view', 'auth', 'mine', '--author', 'ann')
		expect((await json('entry', 'list', 'auth', '--view', 'mine')).count).toBe(1)
	})

	it.each([
		['--as', ['--as', 'zed', 'unread']],
		['--awaits', ['--as', 'ann', 'entry', 'append', 'auth', '--type', 't.n', '--awaits', 'zed']],
		['--mention', ['--as', 'ann', 'entry', 'append', 'auth', '--type', 't.n', '--mention', 'zed']],
		['--owner', ['--as', 'ann', 'channel', 'owner', 'auth', 'zed']],
		['--member', ['--as', 'ann', 'channel', 'create', 'x', '--type', 't.w', '--title', 'X', '--member', 'zed']],
		['--author', ['entry', 'list', 'auth', '--author', 'zed']],
		['--participant', ['state', 'list', '--participant', 'zed']],
		['retire', ['--as', 'ann', 'participant', 'retire', 'zed']],
		['show --as', ['--as', 'zed', 'channel', 'show', 'auth']],
	])('fails with unknown_address for a name nobody has, as %s, and creates nobody', async (_flag, args) => {
		const before = await everyone()
		await expect(json(...args)).rejects.toMatchObject({ code: 'unknown_address', exitCode: 5 })
		expect(await everyone()).toEqual(before)
	})

	it('fails with ambiguous_address, listing the candidates, when two active participants share the name', async () => {
		const other = await register('ann', 'ann2')
		await expect(json('--as', 'ann', 'unread')).rejects.toMatchObject({
			code: 'ambiguous_address',
			exitCode: 4,
			details: {
				candidates: expect.arrayContaining([ann, other].map((id) => expect.objectContaining({ id }))),
			},
		})
		expect((await append('--as', other)).author).toBe(other)
	})

	it('does not match a retired participant by name, but takes its exact id', async () => {
		await append('--as', 'ann')
		await json('--as', 'legion', 'participant', 'retire', 'ann')
		await expect(json('--as', 'ann', 'unread')).rejects.toMatchObject({ code: 'unknown_address' })
		expect((await json('entry', 'list', 'auth', '--author', ann)).count).toBe(1)
		expect((await json('--as', 'legion', 'participant', 'retire', ann)).status).toBe('retired')
		expect((await json('--as', 'legion', 'participant', 'rename', ann, 'anne')).name).toBe('anne')
	})

	it('takes the id of a retired namesake over nothing, and the active one by name', async () => {
		await json('--as', 'legion', 'participant', 'retire', 'ann')
		const next = await register('ann', 'ann2')
		expect((await append('--as', 'ann')).author).toBe(next)
	})
})
