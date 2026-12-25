import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enroll } from '../testing/participants.js'
import { removeTemp, tempDir } from '../testing/temp.js'
import { openStore } from './open.js'
import type { Store } from './types.js'

let dir: string
let store: Store
let alice: string
let entry: string

beforeEach(async () => {
	dir = tempDir('cynapse-known-')
	store = openStore({ path: join(dir, 'a.dna') })
	;({ alice } = await enroll(store, 'alice'))
	await store.createChannel({ handle: 'auth', type: 't.work', title: 'Auth', author: alice })
	entry = (await store.append('auth', { author: alice, type: 't.note', body: 'hi' })).id
})

afterEach(async () => {
	await store.close()
	removeTemp(dir)
})

const note = { type: 't.note', body: 'x' }
const work = { handle: 'other', type: 't.work', title: 'Other' }
const state = { key: 'k', type: 'needs-input', status: 'open' as const }

// A name is not an id either: `alice` is registered, and is still refused.
const calls: Record<string, (who: string) => Promise<unknown>> = {
	'createChannel author': (who) => store.createChannel({ ...work, author: who }),
	'createChannel member': (who) => store.createChannel({ ...work, author: alice, members: [{ participant: who }] }),
	'createChannel author of one that exists': (who) =>
		store.createChannel({ handle: 'auth', type: 't.work', title: 'Auth', author: who, key: undefined }),
	'registerAddress owner': (who) => store.registerAddress({ ...work, author: alice, owner: who }),
	'append author': (who) => store.append('auth', { ...note, author: who }),
	'append awaits': (who) => store.append('auth', { ...note, author: alice, awaits: [who] }),
	'append mentions': (who) => store.append('auth', { ...note, author: alice, mentions: [who] }),
	'appendUnless authors': (who) => store.appendUnless('auth', { ...note, author: alice }, { authors: [who] }),
	'addMember participant': (who) => store.addMember('auth', who, 'member', alice),
	'addMember author': (who) => store.addMember('auth', alice, 'member', who),
	'addRef of a ref it has': async (who) => {
		await store.addRef('auth', 'gh:a/b#1', alice)
		return store.addRef('auth', 'gh:a/b#1', who)
	},
	'renameChannel to its own handle': (who) => store.renameChannel('auth', 'auth', who),
	'pin a pinned entry': async (who) => {
		await store.pin(entry, alice)
		return store.pin(entry, who)
	},
	'editEntry to the same body': (who) => store.editEntry(entry, { body: 'hi' }, who),
	'restoreEntry of a live entry': (who) => store.restoreEntry(entry, who),
	'retireParticipant author': (who) => store.retireParticipant(alice, who),
	'renameParticipant to the same name': (who) => store.renameParticipant(alice, 'alice', who),
	'markRead participant': (who) => store.markRead('auth', who),
	'unread participant': (who) => store.unread(who),
	'awaiting participant': (who) => store.awaiting(who),
	'wait as': (who) => store.wait(entry, { as: who, timeoutMs: 0 }),
	'getChannel as': (who) => store.getChannel('auth', { as: who }),
	'brief as': (who) => store.brief('auth', { as: who }),
	'entries unreadFor': (who) => store.entries('auth', { unreadFor: who }),
	'entries authors': (who) => store.entries('auth', { authors: [who] }),
	'search excludeAuthors': (who) => store.search({ excludeAuthors: [who] }),
	'defineView authors': (who) => store.defineView('auth', 'v', { authors: [who] }, alice),
	'setState participant': (who) => store.setState('auth', { ...state, participant: who }, alice),
	'setState author': (who) => store.setState('auth', state, who),
	'states participant': (who) => store.states({ participant: who }),
}

describe('a participant the store does not know', () => {
	it.each(Object.keys(calls))('is not_found as %s, and nobody is created', async (name) => {
		const call = calls[name] as (who: string) => Promise<unknown>
		const before = await store.participants()
		for (const who of ['bob', 'alice']) await expect(call(who)).rejects.toMatchObject({ code: 'not_found' })
		expect(await store.participants()).toEqual(before)
	})
})

describe('resolveAddress', () => {
	it('takes an exact id before a name that reads the same', async () => {
		const { participant } = await store.registerParticipant({
			key: 'other:alice',
			kind: 'service',
			name: alice,
		})
		expect((await store.resolveAddress(alice)).participant.id).toBe(alice)
		expect((await store.resolveAddress(participant.id)).participant.id).toBe(participant.id)
	})
})
