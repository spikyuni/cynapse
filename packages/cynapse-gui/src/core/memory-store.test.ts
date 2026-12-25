import { describe, expect, it } from 'vitest'
import { createMemoryStore, id } from './memory-store.ts'

async function storeWithMission() {
	const store = createMemoryStore()
	for (const name of ['council', 'builder', 'a']) {
		await store.registerParticipant({ key: `test:${name}`, kind: 'agent', name })
	}
	await store.createChannel({
		handle: 'm-auth',
		type: 'sdd.mission',
		title: 'Auth',
		members: [
			{ participant: id('council'), role: 'owner' },
			{ participant: id('builder'), role: 'agent' },
		],
	})
	return store
}

describe('memory store', () => {
	it('mints ids in arrival order and finds an entry by id', async () => {
		const store = await storeWithMission()
		const first = await store.append('m-auth', { author: id('builder'), type: 'sdd.note', body: 'one' })
		const second = await store.append('m-auth', { author: id('builder'), type: 'sdd.note', body: 'two' })
		expect(first.id).toMatch(/^[0-9a-z]{8}\/\d+$/)
		expect(second.id).not.toBe(first.id)
		expect((await store.entry(second.id))?.body).toBe('two')
		expect((await store.getChannel('m-auth'))?.stats).toMatchObject({ entries: 2, last: second.id })
		expect((await store.entries('m-auth', { after: first.id })).map((e) => e.body)).toEqual(['two'])
	})

	it('links a reply to its parent and thread root', async () => {
		const store = await storeWithMission()
		const root = await store.append('m-auth', { author: id('builder'), type: 'sdd.note', body: 'q' })
		const reply = await store.append('m-auth', { author: id('council'), type: 'sdd.note', body: 'a', parent: root.id })
		const nested = await store.append('m-auth', {
			author: id('builder'),
			type: 'sdd.note',
			body: 'b',
			parent: reply.id,
		})
		expect(nested.parent).toBe(reply.id)
		expect(nested.root).toBe(root.id)
	})

	it('appends unless a reply of the given types already exists', async () => {
		const store = await storeWithMission()
		const decision = await store.append('m-auth', { author: id('builder'), type: 'sdd.decision', body: 'JWT' })
		const unless = { parent: decision.id, types: ['sdd.ratify', 'sdd.override'] }
		const rule = (type: string) =>
			store.appendUnless('m-auth', { author: id('council'), type, parent: decision.id }, unless)
		const first = await rule('sdd.ratify')
		expect(first).toMatchObject({ appended: true, entry: { parent: decision.id } })
		const second = await rule('sdd.override')
		expect(second).toEqual({ appended: false, existing: first.appended && first.entry })
		expect((await store.getChannel('m-auth'))?.stats.entries).toBe(2)
	})

	it('counts unread for members, not their own entries', async () => {
		const store = await storeWithMission()
		await store.append('m-auth', { author: id('builder'), type: 'sdd.note', body: 'x' })
		await store.append('m-auth', { author: id('council'), type: 'sdd.note', body: 'y' })
		await store.append('m-auth', { author: id('builder'), type: 'sdd.note', body: 'z' })
		expect(await store.unread(id('council'))).toEqual([expect.objectContaining({ handle: 'm-auth', count: 2 })])
		await store.markRead('m-auth', id('council'))
		expect(await store.unread(id('council'))).toEqual([])
	})

	it('hides a retracted entry from listings but still finds it by id', async () => {
		const store = await storeWithMission()
		const entry = await store.append('m-auth', { author: id('builder'), type: 'sdd.note', body: 'x' })
		await store.retractEntry(entry.id, id('builder'))
		expect(await store.entries('m-auth')).toEqual([])
		expect(await store.entries('m-auth', { includeDeleted: true })).toHaveLength(1)
		expect(await store.entry(entry.id)).toMatchObject({ body: '', deleted: { by: id('builder') } })
		expect(await store.unread(id('council'))).toEqual([])
	})

	it('filters entries through a named view', async () => {
		const store = await storeWithMission()
		await store.defineView('m-auth', { name: 'distilled', filter: { types: ['sdd.decision'] } })
		await store.append('m-auth', { author: id('builder'), type: 'sdd.note', body: 'x' })
		await store.append('m-auth', { author: id('builder'), type: 'sdd.decision', body: 'y' })
		expect((await store.entries('m-auth', { view: 'distilled' })).map((e) => e.body)).toEqual(['y'])
	})

	it('records a state change without writing an entry', async () => {
		const store = await storeWithMission()
		await store.setState(
			'm-auth',
			{ key: 'q1', type: 'needs-input', status: 'open', participant: id('council') },
			id('builder'),
		)
		expect(await store.states({ status: 'open', participant: id('council') })).toHaveLength(1)
		expect(await store.entries('m-auth')).toEqual([])
	})

	it('searches across channels by tag', async () => {
		const store = await storeWithMission()
		await store.createChannel({ handle: 'm-db', type: 'sdd.mission', title: 'DB' })
		await store.append('m-auth', { author: id('a'), type: 'sdd.note', body: 'x', tags: ['topic:auth'] })
		await store.append('m-db', { author: id('a'), type: 'sdd.note', body: 'y', tags: ['topic:auth'] })
		await store.append('m-db', { author: id('a'), type: 'sdd.note', body: 'z' })
		expect((await store.search({ tags: ['topic:auth'] })).map((e) => e.body)).toEqual(['x', 'y'])
	})

	it('lists what awaits a participant until they reply to it, or it is retracted', async () => {
		const store = await storeWithMission()
		const ask = (body: string) =>
			store.append('m-auth', { author: id('builder'), type: 'sdd.note', body, awaits: [id('council'), id('a')] })
		const first = await ask('one')
		const second = await ask('two')
		const third = await ask('three')
		expect((await store.awaiting(id('council'))).map((e) => e.id)).toEqual([first.id, second.id, third.id])
		const reply = await store.append('m-auth', { author: id('council'), type: 'sdd.note', body: 'y', parent: first.id })
		await store.retractEntry(second.id, id('builder'))
		expect((await store.awaiting(id('council'))).map((e) => e.id)).toEqual([third.id])
		// The wait ends for the one who replied, and for no one else.
		expect((await store.awaiting(id('a'))).map((e) => e.id)).toEqual([first.id, third.id])
		await store.retractEntry(reply.id, id('council'))
		expect((await store.awaiting(id('council'))).map((e) => e.id)).toEqual([first.id, third.id])
		await expect(store.awaiting('nobody')).rejects.toMatchObject({ code: 'not_found' })
	})
})
