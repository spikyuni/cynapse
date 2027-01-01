import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CynapseError } from '../cli-error.js'
import { enroll } from '../testing/participants.js'
import { removeTemp, tempDir } from '../testing/temp.js'
import { openStore } from './open.js'
import type { Store } from './types.js'

let dir: string
let alice: string
let bob: string
let unional: string
let legion: string
let xavier: string
let store: Store

beforeEach(async () => {
	dir = tempDir('cynapse-subjects-')
	store = openStore({ path: join(dir, 'a.dna') })
	;({ alice, bob, unional, legion, xavier } = await enroll(store, 'alice', 'bob', 'unional', 'legion', 'xavier'))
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

const repo = { store: 'gh', nativeId: 'R_kgDOPfmJ6A' }
const issue = { store: 'gh', nativeId: 'I_kwDOPfmJ6M7AAAAB' }

function repoAddress(owner = unional) {
	return store.createChannel({
		handle: 'gh:spikyuni/cynapse',
		type: 'cynapse.repo',
		title: 'spikyuni/cynapse',
		author: legion,
		subject: repo,
		kind: 'address',
		owner,
	})
}

const work = () => store.createChannel({ handle: 'auth', type: 'sdd.mission', title: 'Add auth', author: alice })

const members = async (ref: string) =>
	(await store.getChannel(ref))?.members.map(({ participant, role }) => ({ participant, role }))

describe('channels keyed by subject', () => {
	it('finds the channel by the store and native id', async () => {
		const channel = await repoAddress()
		expect(channel.subjects).toEqual([repo])
		expect((await store.getChannelBySubject(repo))?.id).toBe(channel.id)
		expect(await store.getChannelBySubject(issue)).toBeUndefined()
	})

	it('is a no-op for a second consumer opening the same subject, whatever type it perceives', async () => {
		const input = { handle: 'gh:spikyuni/cynapse/issues/12', subject: issue }
		const first = await store.createChannel({ ...input, type: 'sdd.mission', title: 'Add auth', author: alice })
		const second = await store.createChannel({ ...input, type: 'truss.run', title: 'Auth work', author: bob })
		expect(second.id).toBe(first.id)
		expect(second.type).toBe('sdd.mission')
		expect(await store.listChannels({ kind: 'work' })).toHaveLength(1)
		expect(await store.entries(first.id)).toEqual([])
	})

	it('opens one channel when several consumers open the subject at once', async () => {
		const all = await Promise.all(
			[alice, bob, unional, legion].map((author) =>
				store.createChannel({ handle: 'gh:x/y/1', type: 't', title: 'x', author, subject: issue }),
			),
		)
		expect(new Set(all.map((c) => c.id)).size).toBe(1)
		expect(await store.listChannels({ kind: 'work' })).toHaveLength(1)
	})

	it('accepts a readable reference with a colon as the handle', async () => {
		const channel = await repoAddress()
		expect(channel.handle).toBe('gh:spikyuni/cynapse')
		expect((await store.getChannel('gh:spikyuni/cynapse'))?.id).toBe(channel.id)
	})

	it('keeps a free-string key in the subject: form apart from the subject', async () => {
		const channel = await repoAddress()
		const keyed = await store.createChannel({
			handle: 'x',
			type: 't',
			title: 'x',
			author: alice,
			key: `subject:${repo.store}:${repo.nativeId}`,
		})
		expect(keyed.id).not.toBe(channel.id)
		expect((await store.getChannelBySubject(repo))?.id).toBe(channel.id)
	})

	it('refuses a subject together with a free-string key', async () => {
		const error = await captureError(
			store.createChannel({ handle: 'x', type: 't', title: 'x', author: alice, subject: issue, key: 'k' }),
		)
		expect(error.code).toBe('invalid_input')
	})
})

describe('channel kind and owner', () => {
	it('defaults to a work channel with no owner', async () => {
		const channel = await work()
		expect(channel.kind).toBe('work')
		expect(channel.owner).toBeUndefined()
		expect(channel.subjects).toEqual([])
	})

	it('round-trips an address channel and its owner', async () => {
		await repoAddress()
		expect(await store.getChannel('gh:spikyuni/cynapse')).toMatchObject({ kind: 'address', owner: unional })
		expect((await store.listChannels({ kind: 'address', type: 'cynapse.repo' })).map((c) => c.handle)).toEqual([
			'gh:spikyuni/cynapse',
		])
		expect(await store.listChannels({ kind: 'work' })).toEqual([])
	})

	it('requires a subject and an owner on an address channel and refuses an owner on a work channel', async () => {
		const base = { handle: 'a', type: 't', title: 'a', author: xavier }
		await expect(store.createChannel({ ...base, kind: 'address', owner: xavier })).rejects.toThrow(/subject/)
		await expect(store.createChannel({ ...base, kind: 'address', subject: repo })).rejects.toThrow(/owner/)
		await expect(store.createChannel({ ...base, owner: xavier })).rejects.toThrow(/owner/)
	})

	it('refuses an address channel anchored in another channel', async () => {
		await work()
		const entry = await store.append('auth', { author: alice, type: 'note' })
		await expect(
			store.createChannel({
				handle: 'arb',
				type: 't',
				title: 'arb',
				author: alice,
				anchor: entry.id,
				kind: 'address',
				owner: alice,
			}),
		).rejects.toThrow(/anchor/)
	})

	it('fails with id_conflict when the same subject is opened as the other kind or with another owner', async () => {
		await repoAddress()
		const asWork = store.createChannel({
			handle: 'gh:spikyuni/cynapse',
			type: 'cynapse.repo',
			title: 'x',
			author: alice,
			subject: repo,
		})
		expect((await captureError(asWork)).code).toBe('id_conflict')
		expect((await captureError(repoAddress(bob))).code).toBe('id_conflict')
	})

	it('changes the owner, writing no entry', async () => {
		const channel = await repoAddress()
		expect((await store.setOwner(channel.id, bob, unional)).owner).toBe(bob)
		expect((await store.getChannel(channel.id))?.owner).toBe(bob)
		expect(await store.entries(channel.id)).toEqual([])
	})

	it('makes the owner a member of its address channel', async () => {
		const channel = await repoAddress()
		expect(await members(channel.id)).toEqual([{ participant: unional, role: 'owner' }])
	})

	it('adds the owner once, as owner, when members also lists it', async () => {
		const channel = await store.createChannel({
			handle: 'gh:spikyuni/cynapse',
			type: 'cynapse.repo',
			title: 'spikyuni/cynapse',
			author: legion,
			subject: repo,
			kind: 'address',
			owner: unional,
			members: [
				{ participant: unional, role: 'reviewer' },
				{ participant: bob, role: 'reviewer' },
			],
		})
		expect(await members(channel.id)).toEqual([
			{ participant: unional, role: 'owner' },
			{ participant: bob, role: 'reviewer' },
		])
	})

	it('adds nothing when an address channel is created again', async () => {
		const channel = await repoAddress()
		const { token } = await store.changes()
		await repoAddress()
		expect(await members(channel.id)).toEqual([{ participant: unional, role: 'owner' }])
		expect((await store.changes(token)).channels).toEqual([])
	})

	it('lists an address channel in its owner’s unread', async () => {
		const channel = await repoAddress()
		await store.append(channel.id, { author: bob, type: 'demo.ask', body: 'Can you review the fix today?' })
		expect(await store.unread(unional)).toEqual([{ channelId: channel.id, handle: 'gh:spikyuni/cynapse', count: 1 }])
	})

	it('makes the new owner a member with role owner and the old owner a plain member', async () => {
		const channel = await repoAddress()
		await store.setOwner(channel.id, bob, unional)
		expect(await members(channel.id)).toEqual([
			{ participant: unional, role: 'member' },
			{ participant: bob, role: 'owner' },
		])
	})

	it('keeps the role when the owner is set to the current owner', async () => {
		const channel = await repoAddress()
		await store.setOwner(channel.id, unional, unional)
		expect(await members(channel.id)).toEqual([{ participant: unional, role: 'owner' }])
	})

	it('refuses an owner on a work channel', async () => {
		await work()
		await expect(store.setOwner('auth', bob, alice)).rejects.toThrow(/work channel/)
		expect((await store.getChannel('auth'))?.owner).toBeUndefined()
		expect(await members('auth')).toEqual([])
	})
})

describe('alias keys', () => {
	const moved = { store: 'gh', nativeId: 'I_kwDOOtherRepo' }

	function issueChannel() {
		return store.createChannel({
			handle: 'gh:spikyuni/cynapse/issues/12',
			type: 'sdd.mission',
			title: 'Add auth',
			author: alice,
			subject: issue,
		})
	}

	it('resolves the channel from any of its keys after a move adds one', async () => {
		const channel = await issueChannel()
		expect((await store.addSubject(channel.id, moved, alice)).subjects).toEqual([issue, moved])
		expect((await store.getChannelBySubject(moved))?.id).toBe(channel.id)
		expect((await store.getChannelBySubject(issue))?.id).toBe(channel.id)
	})

	it('opens the existing channel when created from an alias key, keeping its identity', async () => {
		const channel = await issueChannel()
		await store.addSubject(channel.id, moved, alice)
		const reopened = await store.createChannel({
			handle: 'gh:spikyuni/cynapse/issues/12',
			type: 'sdd.mission',
			title: 'Add auth',
			author: bob,
			subject: moved,
		})
		expect(reopened.id).toBe(channel.id)
		expect(await store.listChannels({ kind: 'work' })).toHaveLength(1)
	})

	it('is a no-op to add a key the channel already has', async () => {
		const channel = await issueChannel()
		const { token } = await store.changes()
		await store.addSubject(channel.id, issue, alice)
		expect((await store.getChannel(channel.id))?.subjects).toEqual([issue])
		expect((await store.changes(token)).channels).toEqual([])
	})

	it('refuses a key that belongs to another channel', async () => {
		const channel = await issueChannel()
		await repoAddress()
		await expect(store.addSubject(channel.id, repo, alice)).rejects.toThrow(/already/)
	})
})

describe('registerAddress', () => {
	it('mints a cynapse subject for an address with no native id', async () => {
		const folder = await store.registerAddress({
			handle: 'notes',
			type: 'cynapse.folder',
			title: '~/notes',
			author: alice,
			owner: alice,
		})
		expect(folder).toMatchObject({ kind: 'address', owner: alice })
		const [subject] = folder.subjects
		expect(subject).toEqual({ store: 'cynapse', nativeId: expect.any(String) })
		expect((await store.getChannelBySubject(subject as { store: string; nativeId: string }))?.id).toBe(folder.id)
	})

	it('mints a new address each time, so the caller keeps the one it got', async () => {
		const address = { type: 'cynapse.folder', title: 'a', author: xavier, owner: xavier }
		const a = await store.registerAddress({ ...address, handle: 'a' })
		const b = await store.registerAddress({ ...address, handle: 'b' })
		expect(a.id).not.toBe(b.id)
	})
})

describe('change token', () => {
	it('moves for a subject channel created, keyed again or re-owned', async () => {
		const { token } = await store.changes()
		const channel = await repoAddress()
		const created = await store.changes(token)
		expect(created.channels.map((c) => c.channelId)).toEqual([channel.id])
		await store.addSubject(channel.id, { store: 'gh', nativeId: 'R_moved' }, unional)
		const keyed = await store.changes(created.token)
		expect(keyed.channels.map((c) => c.channelId)).toEqual([channel.id])
		await store.setOwner(channel.id, bob, unional)
		expect((await store.changes(keyed.token)).channels.map((c) => c.channelId)).toEqual([channel.id])
	})
})
