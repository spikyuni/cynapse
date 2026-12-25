import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enroll } from '../testing/participants.js'
import { removeTemp, tempDir } from '../testing/temp.js'
import { openStore } from './open.js'
import type { AppendInput, Channel, Participant, Store } from './types.js'

let dir: string
let alice: string
let bob: string
let carol: string
let store: Store
let legion: Participant
let reviewer: Participant
let inbox: Channel

beforeEach(async () => {
	dir = tempDir('cynapse-delete-')
	store = openStore({ path: join(dir, 'a.dna') })
	;({ alice, bob, carol } = await enroll(store, 'alice', 'bob', 'carol'))
	legion = (await store.registerParticipant({ key: 'cyberlegion:unit/legion', kind: 'service', name: 'cyberlegion' }))
		.participant
	const registered = await store.registerParticipant({
		key: 'cyberlegion:role/reviewer',
		kind: 'agent',
		name: 'reviewer',
		registeredBy: legion.id,
	})
	reviewer = registered.participant
	inbox = registered.channel
})

afterEach(async () => {
	await store.close()
	removeTemp(dir)
})

function send(body: string, extra: Partial<AppendInput> = {}) {
	return store.append(inbox.id, {
		author: alice,
		type: 'cyberlegion.mail',
		body,
		data: { secret: body },
		refs: ['gh:spikyuni/cynapse#60'],
		...extra,
	})
}

const ids = async (entries: Promise<{ id: string }[]>) => (await entries).map((e) => e.id)

describe.each([
	['retractEntry', (id: string, by: string) => store.retractEntry(id, by)],
	['eraseEntry', async (id: string, by: string) => (await store.eraseEntry(id, by)).entry],
] as const)('%s', (name, remove) => {
	it('hides the content and leaves a tombstone that keeps its place', async () => {
		const message = await send('the password is hunter2', { tags: ['cyberlegion.urgent'] })

		const removed = await remove(message.id, reviewer.id)

		const tombstone = await store.entry(message.id)
		expect(tombstone).toEqual(removed)
		expect(tombstone).toMatchObject({
			id: message.id,
			author: alice,
			type: 'cyberlegion.mail',
			body: '',
			tags: [],
			refs: [],
			deleted: { by: reviewer.id, at: expect.any(String) },
		})
		expect(tombstone?.data).toBeUndefined()
		expect(JSON.stringify(tombstone)).not.toContain('hunter2')
		expect(Boolean(tombstone?.deleted?.erased)).toBe(name === 'eraseEntry')
	})

	it('keeps a later entry after a removed last one', async () => {
		const message = await send('last')
		await remove(message.id, reviewer.id)

		const next = await send('after')

		expect(await ids(store.entries(inbox.id, { includeDeleted: true }))).toEqual([message.id, next.id])
		expect((await store.getChannel(inbox.id))?.stats.last).toBe(next.id)
	})

	it('keeps replies resolving their parent and root', async () => {
		const question = await send('question')
		const reply = await store.append(inbox.id, {
			author: reviewer.id,
			type: 'cyberlegion.mail',
			parent: question.id,
		})

		await remove(question.id, reviewer.id)

		expect(await store.entry(reply.id)).toMatchObject({ parent: question.id, root: question.id })
	})

	it('hides tombstones from entries unless includeDeleted is set', async () => {
		const kept = await send('kept')
		const gone = await send('gone')
		await remove(gone.id, reviewer.id)

		expect(await ids(store.entries(inbox.id))).toEqual([kept.id])
		expect(await ids(store.entries(inbox.id, { includeDeleted: true }))).toEqual([kept.id, gone.id])
	})

	it('hides tombstones from search, unread counts and channel stats', async () => {
		const gone = await send('gone')

		await remove(gone.id, reviewer.id)

		expect(await store.search({ types: ['cyberlegion.mail'] })).toEqual([])
		expect(await store.unread(reviewer.id)).toEqual([])
		expect((await store.getChannel(inbox.id, { as: reviewer.id }))?.stats).toMatchObject({ entries: 0, unread: 0 })
	})

	it('refuses to reply to, tag or pin a tombstone', async () => {
		const message = await send('gone')
		await remove(message.id, reviewer.id)

		const deleted = { code: 'deleted' }
		await expect(
			store.append(inbox.id, { author: alice, type: 'cyberlegion.mail', parent: message.id }),
		).rejects.toMatchObject(deleted)
		await expect(store.addTags(message.id, ['cyberlegion.urgent'], reviewer.id)).rejects.toMatchObject(deleted)
		await expect(store.pin(message.id, reviewer.id)).rejects.toMatchObject(deleted)
	})

	it('drops a pinned entry it removes from the pinned list', async () => {
		const message = await send('pinned')
		await store.pin(message.id, reviewer.id)

		await remove(message.id, reviewer.id)

		expect((await store.getChannel(inbox.id))?.pinned).toEqual([])
		expect((await store.brief(inbox.id)).pinned).toEqual([])
	})

	it('moves the change token, so a polling runtime sees it', async () => {
		const message = await send('watched')
		const { token } = await store.changes()

		await remove(message.id, reviewer.id)

		expect((await store.changes(token)).channels.map((c) => c.channelId)).toEqual([inbox.id])
	})
})

describe('a removed entry', () => {
	const again = () =>
		store.appendUnless(
			inbox.id,
			{ author: alice, type: 'cyberlegion.mail', body: 'ruling again' },
			{ types: ['cyberlegion.mail'] },
		)

	it('does not satisfy appendUnless once retracted', async () => {
		await store.retractEntry((await send('ruling')).id, reviewer.id)
		expect((await again()).appended).toBe(true)
	})

	it('does not satisfy appendUnless once erased', async () => {
		await store.eraseEntry((await send('ruling')).id, reviewer.id)
		expect((await again()).appended).toBe(true)
	})

	it('stays as first retracted when retracted again', async () => {
		const message = await send('twice')
		const first = await store.retractEntry(message.id, reviewer.id)
		expect(await store.retractEntry(message.id, alice)).toEqual(first)
	})

	it('can be retracted by anyone on any channel, since no caller can be verified, and says who did', async () => {
		const message = await send('mail')
		await store.createChannel({ handle: 'auth', type: 'sdd.mission', title: 'Auth', author: alice })
		const note = await store.append('auth', { author: alice, type: 'note', body: 'x' })

		expect((await store.retractEntry(message.id, alice)).deleted?.by).toBe(alice)
		expect((await store.retractEntry(note.id, bob)).deleted?.by).toBe(bob)
	})

	it('fails with not_found for an unknown entry', async () => {
		const missing = `${inbox.id.split('/')[0]}/999999`
		await expect(store.retractEntry(missing, reviewer.id)).rejects.toMatchObject({ code: 'not_found' })
		await expect(store.eraseEntry(missing, reviewer.id)).rejects.toMatchObject({ code: 'not_found' })
	})
})

describe('deleteChannel', () => {
	async function workChannel() {
		const channel = await store.createChannel({
			handle: 'auth',
			type: 'sdd.mission',
			title: 'Auth',
			author: alice,
		})
		const one = await store.append('auth', { author: alice, type: 'note', body: 'one' })
		const two = await store.append('auth', { author: bob, type: 'note', body: 'two', parent: one.id })
		return { channel, one, two }
	}

	it('only hides the channel by default, keeping every entry', async () => {
		const { one, two } = await workChannel()

		const result = await store.deleteChannel('auth', carol)

		expect(result).toMatchObject({ erased: 0, channel: { lifecycle: 'deleted' } })
		expect(await ids(store.entries('auth'))).toEqual([one.id, two.id])
	})

	it('erases every entry with erase, and counts them', async () => {
		const { one, two } = await workChannel()

		const result = await store.deleteChannel('auth', carol, { erase: true })

		expect(result.erased).toBe(2)
		expect(await store.entry(one.id)).toMatchObject({ body: '', deleted: { by: carol, erased: true } })
		expect(await store.entry(two.id)).toMatchObject({ parent: one.id, deleted: { by: carol, erased: true } })
		expect(await store.entries('auth')).toEqual([])
	})

	it('moves the channel to the deleted lifecycle and hides it from listings', async () => {
		await workChannel()

		await store.deleteChannel('auth', carol)

		expect((await store.getChannel('auth'))?.lifecycle).toBe('deleted')
		const handles = async (query = {}) => (await store.listChannels(query)).map((c) => c.handle)
		expect(await handles()).not.toContain('auth')
		expect(await handles({ includeDeleted: true })).toContain('auth')
		expect(await handles({ lifecycle: 'deleted' })).toEqual(['auth'])
		expect((await store.tree()).map((t) => t.channel.handle)).not.toContain('auth')
	})

	it('keeps the channel resolvable, so a subject recreated returns it, and setLifecycle restores it', async () => {
		const input = {
			handle: 'gh:x/y/1',
			type: 'gh.issue',
			title: 'x',
			author: alice,
			subject: { store: 'gh', nativeId: 'I_kwDOabc' },
		}
		const channel = await store.createChannel(input)
		await store.deleteChannel(channel.id, carol)

		expect((await store.createChannel(input)).id).toBe(channel.id)
		await store.setLifecycle(channel.id, 'active', carol)
		expect((await store.listChannels()).map((c) => c.id)).toContain(channel.id)
	})

	it('reserves the deleted lifecycle for deleteChannel', async () => {
		await workChannel()

		await expect(store.setLifecycle('auth', 'deleted', carol)).rejects.toThrow(/deleteChannel/)
	})

	it("deletes an address channel too, such as a participant's inbox", async () => {
		await send('mail')

		expect((await store.deleteChannel(inbox.id, alice, { erase: true })).erased).toBe(1)
	})

	it('leaves child channels and their entries alone', async () => {
		const { one } = await workChannel()
		const child = await store.createChannel({
			handle: 'auth-review',
			type: 'sdd.review',
			title: 'r',
			author: alice,
			anchor: one.id,
		})
		const kept = await store.append(child.id, { author: alice, type: 'note', body: 'still here' })

		await store.deleteChannel('auth', carol, { erase: true })

		expect((await store.entry(kept.id))?.body).toBe('still here')
		expect((await store.getChannel(child.id))?.anchor).toMatchObject({ entryId: one.id })
	})

	it('erases nothing more when deleted again', async () => {
		await workChannel()
		await store.deleteChannel('auth', carol, { erase: true })

		expect((await store.deleteChannel('auth', carol, { erase: true })).erased).toBe(0)
	})

	it('erases what arrived since, when deleted again', async () => {
		await workChannel()
		await store.deleteChannel('auth', carol, { erase: true })
		const late = await store.append('auth', { author: alice, type: 'note', body: 'late' })

		expect((await store.deleteChannel('auth', carol, { erase: true })).erased).toBe(1)
		expect((await store.entry(late.id))?.deleted).toBeDefined()
	})

	it('fails with not_found for an unknown channel', async () => {
		await expect(store.deleteChannel('nope', carol)).rejects.toMatchObject({ code: 'not_found' })
	})
})

describe('erased content on disk', () => {
	// Large enough to spill over several pages: scan for the short marker it repeats.
	const marker = 'hunter2-secret-67'
	const secret = `${marker} `.repeat(1_200)

	const holding = () =>
		readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) => {
			const file = join(dir, name)
			return statSync(file).isFile() && readFileSync(file).includes(marker)
		})

	async function leak() {
		await store.createChannel({ handle: 'leak', type: 'sdd.mission', title: 'Leak', author: alice })
		const entry = await store.append('leak', { author: alice, type: 'note', body: secret, data: { s: secret } })
		expect(holding()).not.toEqual([])
		return entry
	}

	it('leaves no copy of an erased entry in the store files', async () => {
		const leaked = await leak()

		await store.eraseEntry(leaked.id, carol)

		expect(holding()).toEqual([])
	})

	it("leaves no copy of an erased channel's entries in the store files", async () => {
		await leak()

		await store.deleteChannel('leak', carol, { erase: true })

		expect(holding()).toEqual([])
	})
})
