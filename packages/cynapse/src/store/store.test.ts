import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CynapseError, renderCliError } from '../cli-error.js'
import { enroll } from '../testing/participants.js'
import { removeTemp, tempDir } from '../testing/temp.js'
import { HANDLED_TAG } from './dna-store.js'
import { openStore } from './open.js'
import type { AppendInput, Store } from './types.js'

let dir: string
let alice: string
let bob: string
let carol: string
let dave: string
let council: string
let bot: string
let xavier: string
let path: string
let store: Store

beforeEach(async () => {
	dir = tempDir('cynapse-store-')
	path = join(dir, 'a.dna')
	store = openStore({ path })
	;({ alice, bob, carol, dave, council, bot, xavier } = await enroll(
		store,
		'alice',
		'bob',
		'carol',
		'dave',
		'council',
		'bot',
		'xavier',
	))
})

afterEach(async () => {
	await store.close()
	removeTemp(dir)
})

async function captureError(promise: Promise<unknown>): Promise<CynapseError> {
	try {
		await promise
	} catch (error) {
		if (error instanceof CynapseError) return error
		throw error
	}
	throw new Error('expected a CynapseError')
}

function mission(handle = 'auth') {
	return store.createChannel({ handle, type: 'sdd.mission', title: 'Add auth', author: alice })
}

const say = (author: string, body: string, more: Partial<AppendInput> = {}, channel = 'auth') =>
	store.append(channel, { author, type: 'note', body, ...more })

const bodies = async (entries: Promise<{ body: string }[]>) => (await entries).map((e) => e.body)

describe('channels', () => {
	it('creates an active channel with a DNA id, and writes no entry for it', async () => {
		const channel = await mission()
		expect(channel.id).toMatch(/^[0-9a-z]{8}\/\d+$/)
		expect(channel).toMatchObject({ handle: 'auth', type: 'sdd.mission', lifecycle: 'active', stats: { entries: 0 } })
		expect(await store.entries('auth')).toEqual([])
	})

	it('opens a keyed channel once', async () => {
		const dm = { handle: 'dm-a-b', type: 'cynapse.dm', title: 'DM', key: 'dm:a,b' }
		const a = await store.createChannel({ ...dm, author: alice })
		const b = await store.createChannel({ ...dm, author: bob })
		expect(b.id).toBe(a.id)
		expect(await store.listChannels({ kind: 'work' })).toHaveLength(1)
	})

	it('branches a child channel from an anchor entry in the parent', async () => {
		await mission()
		const anchor = await store.append('auth', { author: alice, type: 'truss.arbitration-needed', body: 'which?' })
		const input = {
			handle: 'auth-arb-1',
			type: 'truss.arbitration',
			title: 'Token format',
			author: alice,
			anchor: anchor.id,
		}
		const child = await store.createChannel(input)
		expect((await store.createChannel(input)).id).toBe(child.id)
		expect(child.anchor).toEqual({ channelId: anchor.channelId, entryId: anchor.id })
		expect((await store.children('auth')).map((s) => s.handle)).toEqual(['auth-arb-1'])
		const root = (await store.tree()).find((t) => t.channel.handle === 'auth')
		expect(root?.children[0]?.channel.handle).toBe('auth-arb-1')
	})

	it('keeps the old handle as an alias after a rename', async () => {
		const channel = await mission()
		await store.renameChannel('auth', 'auth-v2', alice)
		expect((await store.getChannel('auth'))?.id).toBe(channel.id)
		expect(await store.getChannel('auth-v2')).toMatchObject({ handle: 'auth-v2', aliases: ['auth'] })
	})

	it('refuses a key reused with a different channel, naming the field', async () => {
		const dm = { handle: 'dm-a-b', type: 'cynapse.dm', title: 'DM', author: alice, key: 'dm:a,b' }
		await store.createChannel(dm)
		await store.renameChannel('dm-a-b', 'dm-ab', alice)
		expect((await store.createChannel({ ...dm, author: bob })).handle).toBe('dm-ab')
		const error = await captureError(store.createChannel({ ...dm, title: 'Other' }))
		expect(error).toMatchObject({ code: 'id_conflict' })
		expect(error.message).toContain('title')
		expect((await captureError(store.createChannel({ ...dm, traits: { wake: true } }))).message).toContain('traits')
		expect((await captureError(store.createChannel({ ...dm, handle: 'dm-x' }))).message).toContain('handle')
	})

	it('refuses a handle another channel holds', async () => {
		await mission()
		expect((await captureError(mission())).code).toBe('handle_taken')
	})

	it('adds members and refs when creating', async () => {
		const channel = await store.createChannel({
			handle: 'auth',
			type: 'sdd.mission',
			title: 'Add auth',
			author: alice,
			members: [{ participant: bob, role: 'reviewer' }, { participant: carol }],
			refs: ['gh:spikyuni/cynapse#12'],
		})
		expect(channel).toMatchObject({
			members: [
				{ participant: bob, role: 'reviewer' },
				{ participant: carol, role: 'member' },
			],
			refs: ['gh:spikyuni/cynapse#12'],
		})
	})

	it('creates nothing when a member in the create is invalid', async () => {
		const error = await captureError(
			store.createChannel({
				handle: 'auth',
				type: 'sdd.mission',
				title: 'Add auth',
				author: alice,
				members: [{ participant: bob }, { participant: '' }],
			}),
		)
		expect(error.code).toBe('not_found')
		expect(await store.getChannel('auth')).toBeUndefined()
		expect((await mission()).handle).toBe('auth')
	})

	it('reflects each metadata change in the briefing, writing no entry for it', async () => {
		await mission()
		await store.addMember('auth', bob, 'reviewer', alice)
		await store.addRef('auth', 'gh:spikyuni/cynapse#12', alice)
		const decision = await store.append('auth', { author: alice, type: 'sdd.decision', body: 'use JWT' })
		await store.pin(decision.id, bob)
		await store.setLifecycle('auth', 'reconciled', alice)
		const brief = await store.brief('auth', { as: bob })
		expect(brief.channel).toMatchObject({
			members: [{ participant: bob, role: 'reviewer' }],
			refs: ['gh:spikyuni/cynapse#12'],
			pinned: [decision.id],
			lifecycle: 'reconciled',
			stats: { unread: 1 },
		})
		expect(brief.channel.members[0]?.cursor).toBeUndefined()
		expect(brief.pinned.map((e) => e.body)).toEqual(['use JWT'])
		expect((await store.entries('auth')).map((e) => e.id)).toEqual([decision.id])
	})
})

describe('entries', () => {
	it('matches a type prefix literally and case-sensitively', async () => {
		await mission()
		for (const type of ['x.n', 'demo.msg', 'de_o.msg', 'de%o.msg'])
			await store.append('auth', { author: alice, type, body: type })
		const types = async (type: string) => (await store.entries('auth', { types: [type] })).map((e) => e.type)
		expect(await types('X.*')).toEqual([])
		expect(await types('x.*')).toEqual(['x.n'])
		expect(await types('de_o.*')).toEqual(['de_o.msg'])
		expect(await types('de%o.*')).toEqual(['de%o.msg'])
		const some = await store.entries('auth', {
			types: ['de_o.*', 'de%o.*', 'demo.*'],
			excludeTypes: ['de_o.*'],
		})
		expect(some.map((e) => e.type)).toEqual(['demo.msg', 'de%o.msg'])
	})

	it('keeps entries in arrival order, and reads those after one', async () => {
		await mission()
		const first = await say(alice, 'n1')
		await say(alice, 'n2')
		await say(alice, 'n3')
		expect(await bodies(store.entries('auth'))).toEqual(['n1', 'n2', 'n3'])
		expect(await bodies(store.entries('auth', { after: first.id }))).toEqual(['n2', 'n3'])
		expect((await store.getChannel('auth'))?.stats).toMatchObject({ entries: 3 })
	})

	it('refuses the same key with a different payload, naming the first differing field', async () => {
		await mission()
		await mission('other')
		const parent = await say(alice, 'parent')
		const write = { key: 'k1', author: alice, type: 'note', body: 'once', tags: ['a.x', 'a.y'], data: { n: 1, m: 2 } }
		const first = await store.append('auth', write)
		// A retry with the same payload, keys and tags in another order, is the same write.
		expect((await store.append('auth', { ...write, tags: ['a.y', 'a.x'], data: { m: 2, n: 1 } })).id).toBe(first.id)
		// Tags added later do not make the retry look different.
		await store.addTags(first.id, ['a.z'], bob)
		expect((await store.append('auth', write)).id).toBe(first.id)
		for (const [field, change] of [
			['channel', {}],
			['type', { type: 'other' }],
			['body', { body: 'twice' }],
			['data', { data: { n: 2 } }],
			['tags', { tags: ['a.x'] }],
			['refs', { refs: ['gh:o/r#1'] }],
			['parent', { parent: parent.id }],
			['author', { author: bob }],
		] as [string, Partial<AppendInput>][]) {
			const error = await captureError(store.append(field === 'channel' ? 'other' : 'auth', { ...write, ...change }))
			expect(error, field).toMatchObject({ code: 'id_conflict' })
			expect(error.message, field).toContain('k1')
			expect(error.message, field).toContain(`differs in ${field}`)
		}
	})

	it('treats re-appending under the same key as a no-op', async () => {
		await mission()
		const write = { key: 'once', author: alice, type: 'note', body: 'once' }
		const first = await store.append('auth', write)
		expect(await store.append('auth', write)).toEqual(first)
		expect((await store.getChannel('auth'))?.stats.entries).toBe(1)
	})

	it('finds an entry by id, and nothing for an id it does not have', async () => {
		await mission()
		const note = await say(alice, 'hi')
		expect((await store.entry(note.id))?.body).toBe('hi')
		expect(await store.entry('auth#1')).toBeUndefined()
	})

	it('finds nothing for a well-formed id it does not have', async () => {
		await mission()
		const note = await say(alice, 'hi')
		expect(await store.entry(`${note.id.split('/')[0]}/999999`)).toBeUndefined()
	})

	it('sets root at write time so a thread is one query', async () => {
		await mission()
		const q = await say(alice, 'q')
		const a = await say(bob, 'a', { parent: q.id })
		const b = await say(alice, 'b', { parent: a.id })
		await say(alice, 'elsewhere')
		expect(b).toMatchObject({ parent: a.id, root: q.id })
		expect(await bodies(store.entries('auth', { root: q.id }))).toEqual(['q', 'a', 'b'])
	})

	it('keeps the current tags', async () => {
		await mission()
		const x = await say(alice, 'x', { tags: ['sdd.risk'] })
		await store.addTags(x.id, ['sdd.blocker'], bob)
		await store.removeTags(x.id, ['sdd.risk'], bob)
		expect((await store.entry(x.id))?.tags).toEqual(['sdd.blocker'])
		expect((await store.entries('auth', { tags: ['sdd.blocker'] })).map((e) => e.id)).toEqual([x.id])
		expect(await store.entries('auth', { tags: ['sdd.risk'] })).toEqual([])
	})

	it('reads unread-only, metadata-only, and from the latest summary', async () => {
		await mission()
		await store.addMember('auth', bob, 'reviewer', alice)
		await say(alice, 'old')
		await store.markRead('auth', bob)
		await store.append('auth', { author: alice, type: 'cynapse.summary', body: 'so far' })
		await say(bob, 'mine')
		await say(alice, 'new', { data: { x: 1 } })
		expect(await bodies(store.entries('auth', { unreadFor: bob }))).toEqual(['so far', 'new'])
		expect(await bodies(store.entries('auth', { fromSummary: true }))).toEqual(['so far', 'mine', 'new'])
		const meta = (await store.entries('auth', { metaOnly: true })).at(-1)
		expect(meta).toMatchObject({ type: 'note', body: '' })
		expect(meta?.data).toBeUndefined()
		expect(await store.unread(bob)).toEqual([{ channelId: expect.any(String), handle: 'auth', count: 2 }])
	})

	it('excludes entries by current tag and by author', async () => {
		await mission()
		await say(alice, 'handled', { tags: ['sdd.risk'] })
		await say(bob, 'open')
		const later = await say(carol, 'later handled')
		await store.addTags(later.id, ['x.done'], alice)
		const reopened = await say(carol, 'reopened', { tags: ['x.done'] })
		await store.removeTags(reopened.id, ['x.done'], alice)
		const notes = { types: ['note'] }
		expect(await bodies(store.entries('auth', { ...notes, excludeTags: ['x.done', 'sdd.risk'] }))).toEqual([
			'open',
			'reopened',
		])
		expect(await bodies(store.entries('auth', { ...notes, excludeAuthors: [alice, carol] }))).toEqual(['open'])
		expect(await bodies(store.search({ ...notes, excludeAuthors: [bob], excludeTags: ['sdd.risk'] }))).toEqual([
			'later handled',
			'reopened',
		])
	})

	it("combines a view's exclusions with the query's", async () => {
		await mission()
		await say(alice, 'a', { tags: ['x.done'] })
		await say(bob, 'b')
		await say(carol, 'c')
		await store.defineView('auth', 'open', { types: ['note'], excludeTags: ['x.done'] }, alice)
		expect(await bodies(store.entries('auth', { view: 'open' }))).toEqual(['b', 'c'])
		expect(await bodies(store.entries('auth', { view: 'open', excludeAuthors: [bob] }))).toEqual(['c'])
	})

	describe('followed threads', () => {
		beforeEach(async () => {
			await store.createChannel({ handle: 'bob-inbox', type: 'cynapse.address', title: 'Bob', author: bob })
			await store.addMember('bob-inbox', bob, 'owner', bob)
		})

		const send = (author: string, body: string, parent?: string) =>
			say(author, body, parent ? { parent } : {}, 'bob-inbox')
		const inboxCount = (count: number) => [{ channelId: expect.any(String), handle: 'bob-inbox', count }]

		it('counts a reply to the asker on a channel they are not a member of, until they read it', async () => {
			const question = await send(alice, 'q?')
			await send(carol, 'unrelated')
			expect(await store.unread(alice)).toEqual([])
			await send(bob, 'a', question.id)
			expect(await store.unread(alice)).toEqual(inboxCount(1))
			await store.markRead('bob-inbox', alice)
			expect(await store.unread(alice)).toEqual([])
		})

		it("counts only replies after the follower's cursor, never their own", async () => {
			const question = await send(alice, 'q?')
			await send(bob, 'a1', question.id)
			await send(alice, 'follow-up', question.id)
			const a2 = await send(bob, 'a2', question.id)
			await send(bob, 'a3', question.id)
			await store.markRead('bob-inbox', alice, a2.id)
			expect(await store.unread(alice)).toEqual(inboxCount(1))
		})

		// Only the cursor says what was read: writing later in a thread does not mark it read.
		it("counts replies before the follower's own last entry too, until the cursor passes them", async () => {
			const question = await send(alice, 'q?')
			await send(bob, 'a1', question.id)
			await send(alice, 'follow-up', question.id)
			await send(bob, 'a2', question.id)
			await send(bob, 'a3', question.id)
			expect(await store.unread(alice)).toEqual(inboxCount(3))
		})

		it('does not count a sibling reply for someone who replied but did not start the thread', async () => {
			const root = await send(carol, 'q')
			const mine = await send(alice, 'me too', root.id)
			await send(bob, 'a', root.id)
			expect(await store.unread(alice)).toEqual([])
			await send(bob, 'to alice', mine.id)
			expect(await store.unread(alice)).toEqual(inboxCount(1))
		})

		it('does not double-count a thread in a channel the participant is a member of', async () => {
			await mission()
			await store.addMember('auth', alice, 'owner', alice)
			await store.markRead('auth', alice)
			const question = await say(alice, 'q?')
			await say(bob, 'a', { parent: question.id })
			await say(bob, 'other')
			expect(await store.unread(alice)).toEqual([{ channelId: expect.any(String), handle: 'auth', count: 2 }])
		})

		it('lists member and followed channels together, ordered by handle', async () => {
			await mission()
			await store.addMember('auth', alice, 'owner', alice)
			await say(bob, 'hi')
			const question = await send(alice, 'q?')
			await send(bob, 'a', question.id)
			expect((await store.unread(alice)).map((u) => u.handle)).toEqual(['auth', 'bob-inbox'])
		})
	})

	it('filters through a saved view such as distilled', async () => {
		await mission()
		await say(alice, 'chatter')
		await store.append('auth', { author: alice, type: 'sdd.decision', body: 'decided' })
		await store.defineView('auth', 'distilled', { types: ['sdd.decision'] }, alice)
		expect(await bodies(store.entries('auth', { view: 'distilled' }))).toEqual(['decided'])
		expect(await store.views('auth')).toEqual([
			{ channelId: expect.any(String), name: 'distilled', filter: { types: ['sdd.decision'] } },
		])
	})

	it('searches across channels by type prefix', async () => {
		await mission('a')
		await mission('b')
		await store.append('a', { author: xavier, type: 'sdd.gate', data: { verdict: 'approve' } })
		await store.append('b', { author: xavier, type: 'sdd.gate', data: { verdict: 'reject' } })
		expect((await store.search({ types: ['sdd.*'] })).map((e) => e.channel)).toEqual(['a', 'b'])
	})
})

describe('cynapse.handled', () => {
	async function inbox() {
		await store.registerAddress({
			handle: 'bob-inbox',
			type: 'cynapse.address',
			title: 'Bob',
			author: bob,
			owner: bob,
		})
		await store.addMember('bob-inbox', carol, 'member', bob)
		return say(alice, 'q?', {}, 'bob-inbox')
	}

	it('lets the owner of an address channel add and remove it', async () => {
		const message = await inbox()
		await store.addTags(message.id, [HANDLED_TAG], bob)
		expect((await store.entry(message.id))?.tags).toEqual([HANDLED_TAG])
		expect(await store.entries('bob-inbox', { excludeTags: [HANDLED_TAG], types: ['note'] })).toEqual([])
		await store.removeTags(message.id, [HANDLED_TAG], bob)
		expect((await store.entry(message.id))?.tags).toEqual([])
		expect(await store.entries('bob-inbox')).toHaveLength(1)
	})

	it.each([
		['a member who is not the owner', 'carol'],
		['an observer who is not a member', 'dave'],
	] as const)('rejects %s, changing nothing', async (_, name) => {
		const who = name === 'carol' ? carol : dave
		const message = await inbox()
		expect(await captureError(store.addTags(message.id, [HANDLED_TAG], who))).toMatchObject({
			code: 'not_owner',
			exitCode: 1,
		})
		expect((await store.entry(message.id))?.tags).toEqual([])
		await store.addTags(message.id, [HANDLED_TAG], bob)
		expect(await captureError(store.removeTags(message.id, [HANDLED_TAG], who))).toMatchObject({ code: 'not_owner' })
		expect((await store.entry(message.id))?.tags).toEqual([HANDLED_TAG])
	})

	it('rejects a sender appending an entry already marked handled', async () => {
		await inbox()
		const input = { type: 'note', tags: [HANDLED_TAG] }
		expect(await captureError(store.append('bob-inbox', { ...input, author: alice }))).toMatchObject({
			code: 'not_owner',
		})
		expect((await store.append('bob-inbox', { ...input, author: bob })).tags).toEqual([HANDLED_TAG])
	})

	it('rejects it on a work channel, which has no owner', async () => {
		await mission()
		await store.addMember('auth', alice, 'owner', alice)
		const entry = await store.append('auth', { author: alice, type: 'note' })
		const error = await captureError(store.addTags(entry.id, [HANDLED_TAG], alice))
		expect(error).toMatchObject({ code: 'not_address', exitCode: 1 })
		expect(error.message).toContain('address channels')
		expect(await captureError(store.removeTags(entry.id, [HANDLED_TAG], alice))).toMatchObject({
			code: 'not_address',
		})
		expect(
			await captureError(store.append('auth', { author: alice, type: 'note', tags: [HANDLED_TAG] })),
		).toMatchObject({ code: 'not_address' })
		expect(await store.entries('auth')).toHaveLength(1)
	})

	it('leaves other tags open to anyone', async () => {
		const message = await inbox()
		await store.addTags(message.id, ['sdd.risk'], dave)
		expect((await store.entry(message.id))?.tags).toEqual(['sdd.risk'])
	})
})

describe('appendUnless', () => {
	async function decision() {
		await mission()
		return store.append('auth', { author: alice, type: 'sdd.decision', body: 'JWT' })
	}
	const ruled = (parent: string) => ({ parent, types: ['sdd.ratify', 'sdd.override'] })

	it('appends when no entry matches', async () => {
		const d = await decision()
		const result = await store.appendUnless('auth', { author: council, type: 'sdd.ratify', parent: d.id }, ruled(d.id))
		expect(result).toMatchObject({ appended: true, entry: { type: 'sdd.ratify', parent: d.id } })
		expect((await store.getChannel('auth'))?.stats.entries).toBe(2)
	})

	it('writes nothing and returns the earliest match when one exists', async () => {
		const d = await decision()
		const first = await store.appendUnless('auth', { author: council, type: 'sdd.ratify', parent: d.id }, ruled(d.id))
		await store.append('auth', { author: council, type: 'sdd.ratify', parent: d.id })
		const second = await store.appendUnless(
			'auth',
			{ author: council, type: 'sdd.override', parent: d.id, body: 'No.' },
			ruled(d.id),
		)
		expect(second).toEqual({ appended: false, existing: first.appended && first.entry })
		expect((await store.getChannel('auth'))?.stats.entries).toBe(3)
	})

	it('ignores entries that reply to another entry, or match the parent but not the types', async () => {
		const d = await decision()
		const other = await store.append('auth', { author: alice, type: 'sdd.decision', body: 'Sessions' })
		await store.append('auth', { author: council, type: 'sdd.ratify', parent: other.id })
		await say(bob, 'agreed', { parent: d.id })
		const result = await store.appendUnless('auth', { author: council, type: 'sdd.ratify', parent: d.id }, ruled(d.id))
		expect(result.appended).toBe(true)
	})

	it('treats a retry of the write that landed as that write, not as a conflict', async () => {
		const d = await decision()
		const write = { key: 'ruling-1', author: council, type: 'sdd.ratify', parent: d.id }
		const unless = { parent: d.id, types: ['sdd.ratify'] }
		const first = await store.appendUnless('auth', write, unless)
		expect(await store.appendUnless('auth', write, unless)).toEqual(first)
	})
})

describe('read state and state records', () => {
	it('moves a cursor forward only', async () => {
		await mission()
		const first = await say(alice, 'one')
		const second = await say(alice, 'two')
		expect((await store.markRead('auth', bob)).cursor).toBe(second.id)
		expect((await store.markRead('auth', bob, first.id)).cursor).toBe(second.id)
	})

	it('keeps the current state record, writing no entry', async () => {
		await mission()
		const input = { key: 'escalation', type: 'needs-input', participant: council }
		await store.setState('auth', { ...input, status: 'open' }, bot)
		expect(await store.states({ type: 'needs-input', status: 'open' })).toMatchObject([input])
		const resolved = await store.setState('auth', { ...input, status: 'resolved' }, council)
		expect(resolved).toMatchObject({ status: 'resolved', updatedAt: expect.any(String) })
		expect(await store.states({ type: 'needs-input', status: 'open' })).toEqual([])
		expect(await store.states({ channel: 'auth' })).toEqual([resolved])
		expect(await store.entries('auth')).toEqual([])
	})
})

describe('the store file', () => {
	it('keeps what it holds when opened again', async () => {
		const channel = await mission()
		await say(alice, 'kept')
		await store.close()
		store = openStore({ path })
		expect((await store.getChannel('auth'))?.id).toBe(channel.id)
		expect(await bodies(store.entries('auth'))).toEqual(['kept'])
	})

	it('is set up once when several handles open a fresh file together', async () => {
		const fresh = join(dir, 'fresh.dna')
		const others = [1, 2, 3, 4].map(() => openStore({ path: fresh }))
		try {
			await Promise.all(
				others.map(async (other, i) => {
					const { participant } = await other.registerParticipant({ key: `t:${i}`, kind: 'service', name: `s${i}` })
					await other.createChannel({ handle: `c${i}`, type: 't', title: 'c', author: participant.id })
				}),
			)
			const work = await (others[0] as Store).listChannels({ kind: 'work' })
			expect(work.map((c) => c.handle).sort()).toEqual(['c0', 'c1', 'c2', 'c3'])
		} finally {
			await Promise.all(others.map((other) => other.close()))
		}
	})

	it('reports a file that is not a store as storage, naming the file', async () => {
		const broken = join(dir, 'broken.dna')
		writeFileSync(broken, 'this is not a store, just some text long enough to fill a header. '.repeat(20))
		const other = openStore({ path: broken })
		const error = await captureError(other.listChannels())
		await other.close()
		expect(error).toMatchObject({ code: 'storage', exitCode: 1 })
		expect(renderCliError(error, 'json')).toContain(broken)
		expect(renderCliError(error, 'json')).not.toMatch(/bug in cynapse/)
	})

	it('leaves an error cynapse raised on purpose as it was', async () => {
		const error = await captureError(store.renameChannel('missing', 'x', bob))
		expect(error.code).toBe('not_found')
	})
})
