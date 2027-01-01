import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enroll } from '../testing/participants.js'
import { removeTemp, tempDir } from '../testing/temp.js'
import { openStore } from './open.js'
import type { Store } from './types.js'

let dir: string
let ann: string
let bob: string
let store: Store

beforeEach(async () => {
	dir = tempDir('cynapse-edit-')
	store = openStore({ path: `${dir}/a.dna` })
	;({ ann, bob } = await enroll(store, 'ann', 'bob'))
	await store.createChannel({ handle: 'work', type: 't.work', title: 'Work', author: ann })
})

afterEach(async () => {
	await store.close()
	removeTemp(dir)
})

const say = (body: string, key?: string) => store.append('work', { author: ann, type: 'note', body, key })

describe('editEntry', () => {
	it('replaces the words and says who did and when', async () => {
		const entry = await say('one')
		const edited = await store.editEntry(entry.id, { body: 'two' }, bob)
		expect(edited).toMatchObject({ id: entry.id, body: 'two', edited: { by: bob } })
		expect(edited.edited?.at).toBeTruthy()
		expect((await store.editEntry(entry.id, { body: 'three' }, ann)).body).toBe('three')
		expect((await store.entries('work')).map((e) => e.body)).toEqual(['three'])
	})

	it('writes nothing when the words are the same', async () => {
		const entry = await say('one')
		expect((await store.editEntry(entry.id, { body: 'one' }, ann)).edited).toBeUndefined()
	})

	it('is retracted and restored with the edited words', async () => {
		const entry = await say('one')
		await store.editEntry(entry.id, { body: 'two' }, ann)
		expect((await store.retractEntry(entry.id, ann)).body).toBe('')
		expect(await store.restoreEntry(entry.id, ann)).toMatchObject({ body: 'two', edited: { by: ann } })
		// And again, after a retraction was undone.
		expect((await store.retractEntry(entry.id, ann)).deleted).toBeDefined()
	})

	it('refuses a retracted and an erased entry', async () => {
		const entry = await say('one')
		await store.retractEntry(entry.id, ann)
		await expect(store.editEntry(entry.id, { body: 'two' }, ann)).rejects.toMatchObject({ code: 'deleted' })
		await store.eraseEntry(entry.id, ann)
		await expect(store.editEntry(entry.id, { body: 'two' }, ann)).rejects.toMatchObject({ code: 'deleted' })
	})

	it('leaves no words showing when it crosses a retraction', async () => {
		for (let i = 0; i < 5; i++) {
			const entry = await say(`secret ${i}`)
			const [edit] = await Promise.allSettled([
				store.editEntry(entry.id, { body: `new ${i}` }, bob),
				store.retractEntry(entry.id, ann),
			])
			expect((await store.entry(entry.id))?.body).toBe('')
			if (edit.status === 'rejected') expect(['deleted', 'edit_conflict']).toContain(edit.reason.code)
		}
	})

	it('takes a retry of the write that made an entry, edited since', async () => {
		const entry = await say('one', 'k')
		await store.editEntry(entry.id, { body: 'two' }, ann)
		expect((await say('one', 'k')).id).toBe(entry.id)
	})
})
