/** cynapse is one view in the user's DNA store, beside whatever else is kept there. */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { type Dna, dna } from '@cyberuni/dna'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enroll } from '../testing/participants.js'
import { removeTemp, tempDir } from '../testing/temp.js'
import { openStore, resolveStorePath } from './open.js'
import type { Store } from './types.js'

describe('the default store', () => {
	it("is the user's DNA store, found as DNA finds it", () => {
		expect(resolveStorePath({})).toBe(join(homedir(), '.local/share/dna/store.dna'))
		expect(resolveStorePath({ XDG_DATA_HOME: '/data' })).toBe('/data/dna/store.dna')
		expect(resolveStorePath({ XDG_DATA_HOME: '/data', DNA_STORE: '/else/my.dna' })).toBe('/else/my.dna')
	})
})

describe('in a store that holds other things', () => {
	let dir: string
	let store: Store
	let notes: Dna
	let ada: string

	/** A note of Ada's, with handles that are nobody's but hers. */
	async function note(content: string, ...handles: string[]): Promise<string> {
		const { keys } = await notes.ask({
			do: 'capture',
			view: 'notebook',
			by: ada,
			datums: [
				{ key: 'note', content },
				...handles.flatMap((handle, i) => [
					{ key: `h${i}`, content: handle },
					{ connects: { alias: `#h${i}`, of: '#note' } },
				]),
			],
		})
		return keys.note as string
	}

	beforeEach(async () => {
		dir = tempDir('cynapse-shared-')
		const path = join(dir, 'store.dna')
		notes = dna({ store: path, ...(process.env.DNA_PROGRAM ? { program: process.env.DNA_PROGRAM } : {}) })
		ada = (await notes.ask({ do: 'new-view', name: 'notebook', by: 'Ada', include: ['Ada'] })).by
		store = openStore({ path })
	})

	afterEach(async () => {
		await store.close()
		removeTemp(dir)
	})

	it('is a view of its own, and leaves the others as they are', async () => {
		await enroll(store, 'alice')
		const { views } = await notes.ask({ do: 'views' })
		expect(views.map((one) => one.name).sort()).toEqual(['cynapse', 'notebook'])
		expect(views.find((one) => one.name === 'notebook')?.includes).toEqual([ada])
	})

	it('does not act as something else that is called cynapse', async () => {
		const { keys } = await notes.ask({
			do: 'capture',
			view: 'notebook',
			by: ada,
			datums: [{ key: 'project' }, { content: 'cynapse', connects: { subject: '#project', field: 'dna:name' } }],
		})
		await enroll(store, 'alice')
		const { views } = await notes.ask({ do: 'views' })
		const own = views.find((one) => one.name === 'cynapse')?.id as string
		const { recording } = await notes.ask({ do: 'view', view: own })
		expect(recording?.by).not.toBe(keys.project)
	})

	it("does not take a handle of someone else's for its own", async () => {
		await note('a note', 'channel:auth', 'type:t.note', 'type:t.work', 'message:k1', 'subject:gh:R_1', 'key:cl:alice')
		const { alice } = await enroll(store, 'alice')
		const subject = { store: 'gh', nativeId: 'R_1' }
		const channel = await store.createChannel({ handle: 'auth', type: 't.work', title: 'Auth', author: alice, subject })
		expect(channel).toMatchObject({ handle: 'auth', type: 't.work', title: 'Auth' })
		const entry = await store.append('auth', { author: alice, type: 't.note', body: 'hi', key: 'k1' })
		expect(await store.entries('auth')).toEqual([entry])
		expect(entry).toMatchObject({ type: 't.note', body: 'hi' })
		expect((await store.getChannelBySubject(subject))?.id).toBe(channel.id)
	})

	it('lists only its own entries among what awaits a participant', async () => {
		const { alice, bob } = await enroll(store, 'alice', 'bob')
		const task = await note('water the plants')
		await notes.ask({
			do: 'capture',
			view: 'notebook',
			by: ada,
			datums: [{ connects: { subject: task, field: 'dna:awaits', value: alice } }],
		})
		await store.createChannel({ handle: 'auth', type: 't.work', title: 'Auth', author: bob })
		const asked = await store.append('auth', { author: bob, type: 't.ask', body: 'ok?', awaits: [alice] })
		expect((await store.awaiting(alice)).map((e) => e.id)).toEqual([asked.id])
	})

	it('reports no change for a write that is not its own', async () => {
		const { alice } = await enroll(store, 'alice')
		await store.createChannel({ handle: 'auth', type: 't.work', title: 'Auth', author: alice })
		const { token } = await store.changes()
		const id = await note('a thought')
		await notes.ask({
			do: 'capture',
			view: 'notebook',
			by: ada,
			datums: [{ content: 'a better thought', connects: { subject: id, field: 'dna:text' } }],
		})
		expect((await store.changes(token)).channels).toEqual([])
	})

	it('neither shows, edits, retracts nor erases what is not its own', async () => {
		const { alice } = await enroll(store, 'alice')
		const id = await note('private')
		expect(await store.entry(id)).toBeUndefined()
		for (const act of [
			() => store.editEntry(id, { body: 'x' }, alice),
			() => store.retractEntry(id, alice),
			() => store.eraseEntry(id, alice),
		]) {
			await expect(act()).rejects.toMatchObject({ code: 'not_found' })
		}
		expect((await notes.ask({ do: 'get', ids: [id] })).datums[0]?.content).toBe('private')
	})

	it('erases all entries of a channel and no note', async () => {
		const { alice } = await enroll(store, 'alice')
		await store.createChannel({ handle: 'auth', type: 't.work', title: 'Auth', author: alice })
		await store.append('auth', { author: alice, type: 't.note', body: 'secret' })
		const id = await note('secret')
		await store.deleteChannel('auth', alice, { erase: true })
		expect((await notes.ask({ do: 'get', ids: [id] })).datums[0]?.content).toBe('secret')
	})
})
