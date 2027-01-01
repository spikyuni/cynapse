import { describe, expect, it } from 'vitest'
import { ActionError, answer } from './actions.ts'
import { createFixtureStore } from './fixture.ts'
import { hierarchy } from './hierarchy.ts'
import { createMemoryStore, id } from './memory-store.ts'
import { councilId, findParticipant, participantNames } from './participants.ts'
import { triage } from './triage.ts'

async function register(store: ReturnType<typeof createMemoryStore>, name: string, key = name) {
	return (await store.registerParticipant({ key: `test:${key}`, kind: 'agent', name })).participant
}

describe('the Council', () => {
	it('is the participant named council, by its id', async () => {
		expect(await councilId(await createFixtureStore())).toBe(id('council'))
	})

	it('is nobody in a store where it was never registered: nothing waits, and a write says so', async () => {
		const store = await createFixtureStore()
		const empty = createMemoryStore()
		expect(await councilId(empty).catch((e: unknown) => e)).toBeInstanceOf(ActionError)
		expect(await triage(empty, undefined)).toEqual({ needsInput: [], arbitrations: [], unread: [] })
		const roots = await hierarchy(store, undefined)
		expect(roots.map((n) => [n.unread, n.rollup.needsInput])).toEqual(roots.map(() => [0, 0]))
		await expect(answer(empty, { channel: 'x', key: 'k', body: 'y' })).rejects.toThrow(/participant register/)
	})

	it('is refused when two active participants have the name', async () => {
		const store = createMemoryStore()
		await register(store, 'council')
		await register(store, 'council', 'council-2')
		await expect(councilId(store)).rejects.toThrow(/2 active participants/)
	})
})

describe('findParticipant', () => {
	it('takes an exact id, else the one active participant of the name', async () => {
		const store = createMemoryStore()
		const ann = await register(store, 'ann')
		const all = await store.participants()
		expect(findParticipant(all, ann.id)).toEqual(ann)
		expect(findParticipant(all, 'ann')).toEqual(ann)
		expect(findParticipant(all, 'zed')).toBeUndefined()
	})
})

describe('the memory store', () => {
	it('creates nobody by being named, and refuses an id it does not know', async () => {
		const store = createMemoryStore()
		await store.createChannel({ handle: 'c', type: 't', title: 'C' })
		await expect(store.append('c', { author: 'ann', type: 't' })).rejects.toMatchObject({ code: 'not_found' })
		await expect(store.unread('ann')).rejects.toMatchObject({ code: 'not_found' })
		expect(await store.participants()).toEqual([])
	})
})

describe('participantNames', () => {
	it('names a participant, with the id where two active ones share the name', async () => {
		const store = createMemoryStore()
		const ann = await register(store, 'ann')
		const bob = await register(store, 'bob')
		expect(participantNames(await store.participants())(ann.id)).toBe('ann')
		const other = await register(store, 'ann', 'ann-2')
		const name = participantNames(await store.participants())
		expect([name(ann.id), name(other.id), name(bob.id)]).toEqual([`ann (${ann.id})`, `ann (${other.id})`, 'bob'])
	})

	it('leaves anything else as it is, such as a channel handle that is waiting', () => {
		expect(participantNames([])('arb-auth')).toBe('arb-auth')
	})
})
