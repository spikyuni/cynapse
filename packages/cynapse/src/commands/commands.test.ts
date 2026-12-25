import { readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
	CynapseError,
	EXIT_AMBIGUOUS_ADDRESS,
	EXIT_TIMEOUT,
	EXIT_UNKNOWN_ADDRESS,
	EXIT_USAGE,
	renderCliError,
} from '../cli-error.js'
import { setOutputFormat } from '../output.js'
import { createProgram } from '../program.js'
import { openStore } from '../store/open.js'
import { enroll } from '../testing/participants.js'
import { removeTemp, tempDir } from '../testing/temp.js'

let dir: string
let db: string
let log: { mock: { calls: unknown[][] }; mockClear(): void }

beforeEach(() => {
	dir = tempDir('cynapse-cli-')
	db = join(dir, 'test.dna')
	log = vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
	setOutputFormat('text')
	vi.restoreAllMocks()
	removeTemp(dir)
})

/** Registers these in the test database, and returns their ids. */
async function registered<const Name extends string>(...names: Name[]) {
	const store = openStore({ path: db })
	try {
		return await enroll(store, ...names)
	} finally {
		await store.close()
	}
}

/** Runs one CLI invocation against the test database and returns what it printed. */
async function cli(...args: string[]): Promise<string> {
	log.mockClear()
	setOutputFormat('text')
	await createProgram('0.0.0').parseAsync(['node', 'cynapse', '--db', db, ...args])
	return log.mock.calls.map((call: unknown[]) => String(call[0])).join('\n')
}

async function json<T = any>(...args: string[]): Promise<T> {
	return JSON.parse(await cli('--json', ...args)) as T
}

describe('cynapse channel', () => {
	it('names what was empty', async () => {
		expect(await cli('channel', 'list')).toBe('0 channels found')
	})

	it('creates a channel and shows the briefing in one call', async () => {
		const { bob } = await registered('alice', 'bob')
		await cli(
			'--as',
			'alice',
			'channel',
			'create',
			'auth',
			'--type',
			'sdd.mission',
			'--title',
			'Add auth',
			'--purpose',
			'ship login',
			'--member',
			'bob:reviewer',
			'--context',
			'gh:spikyuni/cynapse#12',
			'--convention',
			'sdd.ledger',
		)
		const brief = await json('--as', 'bob', 'channel', 'show', 'auth')
		expect(brief.channel).toMatchObject({
			handle: 'auth',
			purpose: 'ship login',
			members: [{ participant: bob, role: 'reviewer' }],
			refs: ['gh:spikyuni/cynapse#12'],
			conventions: ['sdd.ledger'],
			stats: { entries: 0, unread: 0 },
		})
		expect(await cli('channel', 'show', 'auth')).toContain(
			'refs: [spikyuni/cynapse#12](https://github.com/spikyuni/cynapse/issues/12)',
		)
	})

	it('lists and draws the tree of anchored children', async () => {
		await registered('a')
		await cli('--as', 'a', 'channel', 'create', 'epic', '--type', 'sdd.epic', '--title', 'Epic')
		const anchor = await json('--as', 'a', 'entry', 'append', 'epic', '--type', 'sdd.mission.opened', '--body', 'm1')
		await cli('--as', 'a', 'channel', 'create', 'm1', '--type', 'sdd.mission', '--title', 'M1', '--anchor', anchor.id)
		expect(await cli('channel', 'tree', 'epic')).toMatch(/^epic .*\n {2}m1 /)
		expect((await json('channel', 'list', '--anchored-in', 'epic')).items.map((s: any) => s.handle)).toEqual(['m1'])
	})
})

describe('cynapse channel, keyed by subject', () => {
	const repo = ['--store', 'gh', '--native-id', 'R_kgDOPfmJ6A']
	let ids: Record<'legion' | 'unional' | 'alice' | 'bob' | 'a', string>

	beforeEach(async () => {
		ids = await registered('legion', 'unional', 'alice', 'bob', 'a')
	})
	const createRepo = (...extra: string[]) =>
		json(
			'--as',
			'legion',
			'channel',
			'create',
			'gh:spikyuni/cynapse',
			'--type',
			'cynapse.repo',
			'--title',
			'spikyuni/cynapse',
			...repo,
			'--kind',
			'address',
			'--owner',
			'unional',
			...extra,
		)

	it('creates an address channel from a store and native id, with its owner in --json', async () => {
		const created = await createRepo()
		expect(created).toMatchObject({
			handle: 'gh:spikyuni/cynapse',
			kind: 'address',
			owner: ids.unional,
			subjects: [{ store: 'gh', nativeId: 'R_kgDOPfmJ6A' }],
		})
		expect((await createRepo()).id).toBe(created.id)
		expect((await json('channel', 'list', '--kind', 'address', '--type', 'cynapse.repo')).count).toBe(1)
		expect(await cli('channel', 'show', 'gh:spikyuni/cynapse')).toContain('address of unional')
	})

	it('defaults to a work channel keyed by its subject', async () => {
		const created = await json(
			'--as',
			'alice',
			'channel',
			'create',
			'gh:spikyuni/cynapse/issues/12',
			'--type',
			'sdd.mission',
			'--title',
			'Add auth',
			'--store',
			'gh',
			'--native-id',
			'I_kwDO12',
		)
		expect(created).toMatchObject({ kind: 'work', subjects: [{ store: 'gh', nativeId: 'I_kwDO12' }] })
		expect(created.owner).toBeUndefined()
	})

	it('registers an address with a minted key when no store is given', async () => {
		const folder = await json(
			'--as',
			'alice',
			'channel',
			'create',
			'notes',
			'--type',
			'cynapse.folder',
			'--title',
			'~/notes',
			'--kind',
			'address',
			'--owner',
			'alice',
		)
		expect(folder).toMatchObject({ kind: 'address', owner: ids.alice, subjects: [{ store: 'cynapse' }] })
	})

	it('resolves a channel by store and native id, including an alias key', async () => {
		const created = await createRepo()
		await cli('--as', 'unional', 'channel', 'add-key', 'gh:spikyuni/cynapse', '--store', 'gh', '--native-id', 'R_moved')
		const found = await json('channel', 'resolve', '--store', 'gh', '--native-id', 'R_moved')
		expect(found.id).toBe(created.id)
		await expect(cli('channel', 'resolve', '--store', 'gh', '--native-id', 'R_none')).rejects.toMatchObject({
			code: 'not_found',
		})
	})

	it('changes the owner of an address channel', async () => {
		await createRepo()
		const logged = await json('--as', 'unional', 'channel', 'owner', 'gh:spikyuni/cynapse', 'bob')
		expect(logged).toMatchObject({ owner: ids.bob })
	})

	it('rejects an unknown kind, an address without an owner and a store without a native id as usage errors', async () => {
		await expect(createRepo('--kind', 'dm')).rejects.toMatchObject({ exitCode: EXIT_USAGE })
		await expect(
			cli('--as', 'a', 'channel', 'create', 'x', '--type', 't', '--title', 'x', '--kind', 'address'),
		).rejects.toMatchObject({ exitCode: EXIT_USAGE })
		await expect(
			cli('--as', 'a', 'channel', 'create', 'x', '--type', 't', '--title', 'x', '--store', 'gh'),
		).rejects.toMatchObject({ exitCode: EXIT_USAGE })
	})
})

describe('cynapse entry', () => {
	let ids: Record<'alice' | 'bob' | 'carol', string>

	beforeEach(async () => {
		ids = await registered('alice', 'bob', 'carol')
		await cli('--as', 'alice', 'channel', 'create', 'auth', '--type', 'sdd.mission', '--title', 'Add auth')
	})

	const append = (author: string, ...args: string[]) => json('--as', author, 'entry', 'append', 'auth', ...args)
	const note = (author: string, body: string, ...args: string[]) =>
		append(author, '--type', 'note', '--body', body, ...args)

	it('appends and shows an entry by its id, rendering refs', async () => {
		const appended = await append(
			'alice',
			'--type',
			'sdd.decision',
			'--body',
			'use JWT',
			'--ref',
			'gh:spikyuni/cynapse#12',
			'--tag',
			'sdd.risk',
			'--data',
			'{"choice":"jwt"}',
		)
		expect(appended).toMatchObject({ author: ids.alice, tags: ['sdd.risk'], data: { choice: 'jwt' } })
		const shown = await json('entry', 'show', appended.id)
		expect(shown.links[0].url).toBe('https://github.com/spikyuni/cynapse/issues/12')
		expect(await cli('entry', 'show', appended.id)).toContain('use JWT')
	})

	it('is idempotent on --key', async () => {
		const first = await note('alice', 'x', '--key', 'k1')
		expect((await note('alice', 'x', '--key', 'k1')).id).toBe(first.id)
		expect((await json('entry', 'list', 'auth')).count).toBe(1)
		await expect(note('alice', 'y', '--key', 'k1')).rejects.toMatchObject({ code: 'id_conflict' })
	})

	it('lists unread, meta-only, by type and by tag, and advances with read', async () => {
		await note('alice', 'hello')
		const decision = await append('alice', '--type', 'sdd.decision', '--body', 'd')
		await cli('--as', 'bob', 'tag', decision.id, 'sdd.key')
		expect((await json('--as', 'bob', 'entry', 'list', 'auth', '--unread')).count).toBe(2)
		expect((await json('entry', 'list', 'auth', '--meta-only')).items[1].body).toBe('')
		expect((await json('entry', 'list', 'auth', '--type', 'sdd.*')).count).toBe(1)
		expect((await json('entry', 'list', 'auth', '--tag', 'sdd.key')).items[0].id).toBe(decision.id)
		await cli('--as', 'bob', 'read', 'auth')
		expect(await cli('--as', 'bob', 'entry', 'list', 'auth', '--unread')).toBe('0 unread entries found')
	})

	it('excludes by tag and by author, and saves both in a view', async () => {
		const a = await note('alice', 'a')
		await note('bob', 'b')
		await note('carol', 'c')
		await cli('--as', 'alice', 'tag', a.id, 'x.done')
		const bodies = async (...args: string[]) =>
			(await json('entry', 'list', 'auth', '--type', 'note', ...args)).items.map((e: any) => e.body)
		expect(await bodies('--exclude-tag', 'x.done')).toEqual(['b', 'c'])
		expect(await bodies('--exclude-author', 'alice', '--exclude-author', 'bob')).toEqual(['c'])
		await cli(
			'--as',
			'alice',
			'channel',
			'view',
			'auth',
			'open',
			'--exclude-tag',
			'x.done',
			'--exclude-author',
			'carol',
		)
		expect(await bodies('--view', 'open')).toEqual(['b'])
	})

	it('lets only the owner of an address channel tag an entry cynapse.handled', async () => {
		await cli(
			'--as',
			'bob',
			'channel',
			'create',
			'bob-inbox',
			'--type',
			'cynapse.inbox',
			'--title',
			'Bob',
			'--kind',
			'address',
			'--owner',
			'bob',
		)
		const asked = await json('--as', 'alice', 'entry', 'append', 'bob-inbox', '--type', 'note', '--body', 'q?')
		const rejected = await cli('--as', 'alice', 'tag', asked.id, 'cynapse.handled').catch((e: unknown) => e)
		expect(rejected).toMatchObject({ code: 'not_owner', exitCode: 1 })
		expect(await cli('--as', 'bob', 'tag', asked.id, 'cynapse.handled')).toBe(`${asked.id} tags: cynapse.handled`)
		await expect(cli('--as', 'alice', 'tag', asked.id, '--remove', 'cynapse.handled')).rejects.toMatchObject({
			code: 'not_owner',
		})
		expect(await cli('--as', 'bob', 'tag', asked.id, '--remove', 'cynapse.handled')).toBe(`${asked.id} tags: none`)
		const work = await note('alice', 'w')
		await expect(cli('--as', 'alice', 'tag', work.id, 'cynapse.handled')).rejects.toMatchObject({
			code: 'not_address',
		})
	})

	it('waits for a reply and prints it, or times out with its own exit code', async () => {
		const question = await note('alice', 'q?')
		const wait = ['--as', 'alice', 'entry', 'wait', question.id, '--timeout', '0'] as const
		const timedOut = await cli(...wait).catch((e: unknown) => e)
		expect(timedOut).toMatchObject({ code: 'timeout', exitCode: EXIT_TIMEOUT })
		const reply = await note('bob', 'yes', '--parent', question.id)
		expect(await json(...wait)).toMatchObject({ id: reply.id, author: ids.bob, body: 'yes' })
		expect(await cli(...wait)).toContain(`${reply.id}  note  by bob`)
	})

	it('rejects a --timeout that is not a number of seconds', async () => {
		const error = await cli('--as', 'alice', 'entry', 'wait', 'x', '--timeout', 'soon').catch((e: unknown) => e)
		expect(error).toMatchObject({ exitCode: EXIT_USAGE })
	})

	it('requires a participant for a write', async () => {
		vi.stubEnv('CYNAPSE_PARTICIPANT', '')
		const error = await cli('entry', 'append', 'auth', '--type', 'note').catch((e: unknown) => e)
		expect(error).toBeInstanceOf(CynapseError)
		expect((error as CynapseError).exitCode).toBe(EXIT_USAGE)
		vi.unstubAllEnvs()
	})

	it('fails with a named error for an unknown channel', async () => {
		await expect(cli('entry', 'list', 'nope')).rejects.toThrow('no channel found for "nope"')
		await expect(cli('entry', 'list', 'nope')).rejects.toMatchObject({ code: 'not_found' })
		await expect(cli('entry', 'show', 'nope#9')).rejects.toMatchObject({ code: 'not_found' })
		await expect(cli('entry', 'show', 'aaaaaaaa/9')).rejects.toMatchObject({ code: 'not_found' })
	})
})

describe('cynapse state', () => {
	beforeEach(async () => {
		await registered('a', 'council')
	})

	it('sets, lists and resolves a needs-input record, and sets the lifecycle', async () => {
		await cli('--as', 'a', 'channel', 'create', 'arb', '--type', 'truss.arbitration', '--title', 'Arb')
		await cli(
			'--as',
			'a',
			'state',
			'set',
			'arb',
			'escalation',
			'--type',
			'needs-input',
			'--status',
			'open',
			'--participant',
			'council',
		)
		expect((await json('state', 'list', '--participant', 'council', '--status', 'open')).count).toBe(1)
		await cli('--as', 'council', 'state', 'set', 'arb', 'escalation', '--type', 'needs-input', '--status', 'resolved')
		expect(await cli('state', 'list', '--status', 'open')).toBe('0 state records found')
		await cli('--as', 'a', 'state', 'lifecycle', 'arb', 'reconciled')
		expect((await json('channel', 'show', 'arb')).channel.lifecycle).toBe('reconciled')
	})

	it.each([
		['list', ['state', 'list', '--status', 'opne']],
		['set', ['--as', 'a', 'state', 'set', 'arb', 'k', '--type', 'lease', '--status', 'opne']],
	])('rejects an unknown --status on state %s as a usage error', async (_name, args) => {
		const error = await cli(...args).catch((e: unknown) => e)
		expect(error).toBeInstanceOf(CynapseError)
		expect((error as CynapseError).message).toBe('--status must be open or resolved')
		expect((error as CynapseError).exitCode).toBe(EXIT_USAGE)
	})
})

describe('cynapse dev seed', () => {
	// The default store is the user's own, with whatever else they keep in DNA.
	it.each([
		['with no --db', () => []],
		['with no --db, to reset', () => ['--reset']],
		['named by --db', (own: string) => ['--db', own]],
		['named by --db, to reset', (own: string) => ['--db', own, '--reset']],
		['named by --db through a link, to reset', (_: string, link: string) => ['--db', link, '--reset']],
	])("refuses the user's own store %s, and leaves it alone", async (_, args) => {
		const own = join(dir, 'own.dna')
		const link = join(dir, 'link.dna')
		writeFileSync(own, 'real data')
		symlinkSync(own, link)
		vi.stubEnv('DNA_STORE', own)
		const error = await createProgram('0.0.0')
			.parseAsync(['node', 'cynapse', 'dev', 'seed', ...args(own, link)])
			.catch((e: unknown) => e)
		vi.unstubAllEnvs()
		expect(error).toBeInstanceOf(CynapseError)
		expect((error as CynapseError).exitCode).toBe(EXIT_USAGE)
		expect((error as CynapseError).message).toMatch(/--db/)
		expect(readFileSync(own, 'utf8')).toBe('real data')
	})

	it('rebuilds an explicit --db with --reset', async () => {
		await cli('dev', 'seed')
		const seeded = await json('dev', 'seed', '--reset')
		expect(seeded.db).toBe(db)
		expect(seeded.channels.length).toBeGreaterThan(0)
	})
})

describe('cynapse changes', () => {
	it('lists every channel without --since, then only what changed after the token', async () => {
		await registered('alice', 'bob')
		await cli('--as', 'alice', 'channel', 'create', 'auth', '--type', 'sdd.mission', '--title', 'Add auth')
		await cli('--as', 'alice', 'channel', 'create', 'docs', '--type', 'sdd.mission', '--title', 'Docs')
		const all = await json('changes')
		const handles = all.items.map((c: any) => c.handle)
		expect(handles).toEqual(['alice', 'auth', 'bob', 'docs', 'registrar'])
		expect(all.count).toBe(5)

		const written = await json('--as', 'bob', 'entry', 'append', 'docs', '--type', 'note')
		const next = await json('changes', '--since', all.token)
		expect(next.items).toEqual([expect.objectContaining({ handle: 'docs', last: written.id })])
		expect(await cli('changes', '--since', all.token)).toBe(`docs  ${written.id}\ntoken: ${next.token}`)
	})

	it('names what was empty and still gives the token to poll with', async () => {
		await registered('alice')
		await cli('--as', 'alice', 'channel', 'create', 'auth', '--type', 'sdd.mission', '--title', 'Add auth')
		const { token } = await json('changes')
		expect(await json('changes', '--since', token)).toEqual({ count: 0, entity: 'changed channels', items: [], token })
		expect(await cli('changes', '--since', token)).toBe(`0 changed channels found\ntoken: ${token}`)
	})

	it('fails with a coded error for a token it cannot read', async () => {
		await expect(cli('changes', '--since', 'nope')).rejects.toMatchObject({ code: 'invalid_token' })
	})
})

describe('cynapse participant', () => {
	let unit: string

	beforeEach(async () => {
		unit = (
			await json(
				'participant',
				'register',
				'cyberlegion:unit/1',
				'--kind',
				'service',
				'--name',
				'cyberlegion',
				'--self',
			)
		).participant.id
	})

	function register(key: string, name: string, kind = 'agent') {
		return json('--as', unit, 'participant', 'register', key, '--kind', kind, '--name', name)
	}

	it('registers a participant with its address channel, as the acting unit', async () => {
		const registered = await register('cyberlegion:role/reviewer', 'reviewer')
		expect(registered).toMatchObject({
			participant: {
				kind: 'agent',
				name: 'reviewer',
				status: 'active',
				registeredBy: unit,
			},
			channel: { handle: 'reviewer', kind: 'address', owner: registered.participant.id },
		})
		expect(
			await cli(
				'--as',
				unit,
				'participant',
				'register',
				'cyberlegion:role/reviewer',
				'--kind',
				'agent',
				'--name',
				'reviewer',
			),
		).toContain('reviewer')
	})

	it('resolves a name, and lists, retires and renames', async () => {
		const { participant } = await register('cyberlegion:role/reviewer', 'reviewer')
		expect(await json('participant', 'resolve', 'reviewer')).toMatchObject({ participant: { id: participant.id } })

		await cli('--as', unit, 'participant', 'rename', participant.id, 'critic')
		expect(await json('participant', 'resolve', 'reviewer')).toMatchObject({ participant: { name: 'critic' } })

		await cli('--as', unit, 'participant', 'retire', participant.id)
		expect(await json('participant', 'list', '--status', 'retired')).toMatchObject({
			count: 1,
			items: [{ id: participant.id, status: 'retired' }],
		})
		expect(await json('participant', 'list', '--registered-by', unit, '--status', 'active')).toMatchObject({
			count: 1,
			items: [{ id: unit }],
		})
		expect(await cli('participant', 'list', '--status', 'retired')).toContain(
			`${participant.id}  agent  critic  retired`,
		)
	})

	it('fails an ambiguous name with its exit code and every candidate, in text and --json', async () => {
		const first = await register('cyberlegion:role/reviewer', 'reviewer')
		const second = await register('other:role/reviewer', 'reviewer', 'human')

		const error = await cli('participant', 'resolve', 'reviewer').catch((e: unknown) => e)
		expect(error).toMatchObject({ code: 'ambiguous_address', exitCode: EXIT_AMBIGUOUS_ADDRESS })
		const text = renderCliError(error)
		const rendered = JSON.parse(renderCliError(error, 'json'))
		for (const { participant } of [first, second]) {
			expect(text).toContain(participant.id)
			expect(rendered.error.candidates).toContainEqual({
				id: participant.id,
				kind: participant.kind,
				name: 'reviewer',
				registeredBy: unit,
			})
		}
		expect(await json('participant', 'resolve', 'reviewer', '--kind', 'human')).toMatchObject({
			participant: { id: second.participant.id },
		})
	})

	it('fails an unknown name with its exit code', async () => {
		await expect(cli('participant', 'resolve', 'nobody')).rejects.toMatchObject({
			code: 'unknown_address',
			exitCode: EXIT_UNKNOWN_ADDRESS,
		})
	})

	it('rejects an unknown kind or status as a usage error', async () => {
		await expect(register('cyberlegion:role/x', 'x', 'robot')).rejects.toMatchObject({ exitCode: EXIT_USAGE })
		await expect(cli('participant', 'list', '--status', 'gone')).rejects.toMatchObject({ exitCode: EXIT_USAGE })
		await expect(cli('participant', 'resolve', 'x', '--kind', 'robot')).rejects.toMatchObject({ exitCode: EXIT_USAGE })
	})
})

describe('cynapse entry send', () => {
	let unit: string
	let alice: string

	beforeEach(async () => {
		unit = (
			await json(
				'participant',
				'register',
				'cyberlegion:unit/1',
				'--kind',
				'service',
				'--name',
				'cyberlegion',
				'--self',
			)
		).participant.id
		;({ alice } = await registered('alice'))
		await cli(
			'--as',
			unit,
			'participant',
			'register',
			'cyberlegion:role/reviewer',
			'--kind',
			'agent',
			'--name',
			'reviewer',
		)
	})

	it("appends to the addressee's address channel, resolved by name", async () => {
		const sent = await json('--as', 'alice', 'entry', 'send', 'reviewer', '--type', 'note', '--body', 'please review')
		expect(sent).toMatchObject({ channel: 'reviewer', author: alice, body: 'please review' })
		expect(await cli('--as', 'alice', 'entry', 'send', 'reviewer', '--type', 'note', '--body', 'again')).toMatch(
			/^sent \S+ to reviewer$/,
		)
	})

	it('never creates the addressee: a typo fails with unknown_address and adds no participant', async () => {
		const before = await json('participant', 'list')
		await expect(
			cli('--as', 'alice', 'entry', 'send', 'reviwer', '--type', 'note', '--body', 'hi'),
		).rejects.toMatchObject({ code: 'unknown_address', exitCode: EXIT_UNKNOWN_ADDRESS })
		expect((await json('participant', 'list')).items.map((p: { id: string }) => p.id)).not.toContain('reviwer')
		expect((await json('participant', 'list')).count).toBe(before.count)
	})

	it('does not send to a retired participant', async () => {
		const { participant } = await json('participant', 'resolve', 'reviewer')
		await cli('--as', unit, 'participant', 'retire', participant.id)
		await expect(cli('--as', 'alice', 'entry', 'send', 'reviewer', '--type', 'note')).rejects.toMatchObject({
			code: 'unknown_address',
		})
	})
})

describe('cynapse entry delete and channel delete', () => {
	let ids: Record<'alice' | 'bob', string>

	beforeEach(async () => {
		ids = await registered('alice', 'bob')
		await cli('--as', 'alice', 'channel', 'create', 'auth', '--type', 'sdd.mission', '--title', 'Add auth')
	})

	const note = (body: string) =>
		json('--as', 'alice', 'entry', 'append', 'auth', '--type', 'note', '--body', body, '--tag', 'x.t', '--data', '{}')

	it('edits the body of an entry', async () => {
		const sent = await note('one')

		expect(await cli('--as', 'bob', 'entry', 'edit', sent.id, '--body', 'two')).toBe(`edited ${sent.id} in auth`)

		expect(await json('entry', 'show', sent.id)).toMatchObject({ body: 'two', edited: { by: ids.bob } })
		await expect(cli('--as', 'bob', 'entry', 'edit', sent.id)).rejects.toMatchObject({ exitCode: EXIT_USAGE })
	})

	it('retracts one entry, hiding it from entry list, and restores it', async () => {
		const sent = await note('secret')

		expect(await cli('--as', 'bob', 'entry', 'delete', sent.id)).toBe(`retracted ${sent.id} in auth`)

		expect(await json('entry', 'show', sent.id)).toMatchObject({ body: '', tags: [], deleted: { by: ids.bob } })
		expect(await json('entry', 'list', 'auth')).toMatchObject({ count: 0 })
		expect(await json('entry', 'list', 'auth', '--include-deleted')).toMatchObject({
			count: 1,
			items: [{ id: sent.id }],
		})
		expect(await cli('entry', 'list', 'auth', '--include-deleted')).toContain('(retracted by bob)')

		await cli('--as', 'bob', 'entry', 'restore', sent.id)
		expect(await json('entry', 'show', sent.id)).toMatchObject({ body: 'secret', tags: ['x.t'], data: {} })
	})

	it('erases an entry for good, naming who asked', async () => {
		const sent = await note('secret')

		const erased = await json('--as', 'bob', 'entry', 'delete', sent.id, '--erase')

		expect(erased).toMatchObject({ entry: { id: sent.id, body: '', deleted: { erased: true, by: ids.bob } }, left: [] })
		await expect(cli('--as', 'bob', 'entry', 'restore', sent.id)).rejects.toMatchObject({ code: 'deleted' })
	})

	it('deletes a channel, hiding it from channel list unless asked, and keeps its entries', async () => {
		const sent = await note('one')

		expect(await cli('--as', 'bob', 'channel', 'delete', 'auth')).toBe('deleted auth')
		expect(await cli('channel', 'list', '--kind', 'work')).toBe('0 channels found')
		expect(await json('channel', 'list', '--kind', 'work', '--include-deleted')).toMatchObject({
			items: [{ handle: 'auth', lifecycle: 'deleted' }],
		})
		expect(await json('entry', 'show', sent.id)).toMatchObject({ body: 'one' })

		expect(await cli('--as', 'bob', 'channel', 'delete', 'auth', '--erase')).toBe('deleted auth, erasing 1 entry')
		expect(await json('entry', 'show', sent.id)).toMatchObject({ body: '', deleted: { erased: true } })
	})
})
