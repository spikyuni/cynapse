import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTemp, tempDir } from '../testing/temp.js'
import { openStore } from './open.js'
import type { AppendInput, Store } from './types.js'

let dir: string
let store: Store

beforeEach(async () => {
	dir = tempDir('cynapse-waits-')
	store = openStore({ path: join(dir, 'a.dna') })
	for (const id of ['ann', 'bob', 'carl', 'dee']) await store.addParticipant({ id, kind: 'agent', name: id })
	await store.createChannel({ handle: 'work', type: 't.work', title: 'Work', author: 'ann' })
})

afterEach(async () => {
	await store.close()
	removeTemp(dir)
})

const say = (author: string, body: string, more: Partial<AppendInput> = {}, channel = 'work') =>
	store.append(channel, { author, type: 'note', body, ...more })
const waitingOn = async (who: string) => (await store.awaiting(who)).map((e) => e.body)

describe('when a wait ends', () => {
	it('goes on when the asker adds to their own question', async () => {
		const question = await say('ann', 'q', { awaits: ['bob'] })
		await say('ann', 'ps: soon', { parent: question.id })
		expect(await waitingOn('bob')).toEqual(['q'])
	})

	it('ends for the one awaited participant who answers, and for no other', async () => {
		const question = await say('ann', 'q', { awaits: ['bob', 'carl'] })
		await say('carl', 'a', { parent: question.id })
		expect(await waitingOn('carl')).toEqual([])
		expect(await waitingOn('bob')).toEqual(['q'])
	})

	it('starts again when the answer is retracted, and ends again when it is restored', async () => {
		const question = await say('ann', 'q', { awaits: ['bob', 'carl'] })
		const answer = await say('carl', 'a', { parent: question.id })
		await store.retractEntry(answer.id, 'carl')
		expect(await waitingOn('carl')).toEqual(['q'])
		expect(await waitingOn('bob')).toEqual(['q'])
		await store.restoreEntry(answer.id, 'carl')
		expect(await waitingOn('carl')).toEqual([])
	})

	it('stays ended by a second answer when the first is retracted', async () => {
		const question = await say('ann', 'q', { awaits: ['bob'] })
		const first = await say('bob', 'a', { parent: question.id })
		await say('bob', 'b', { parent: question.id })
		await store.retractEntry(first.id, 'bob')
		expect(await waitingOn('bob')).toEqual([])
	})

	it("ends the owner's wait when they set cynapse.handled, and brings it back when they remove it", async () => {
		await store.registerAddress({ handle: 'bob-inbox', type: 't.inbox', title: 'Bob', author: 'bob', owner: 'bob' })
		const question = await say('ann', 'q', { awaits: ['bob', 'carl'] }, 'bob-inbox')
		await store.addTags(question.id, ['cynapse.handled'], 'bob')
		expect(await waitingOn('bob')).toEqual([])
		expect(await waitingOn('carl')).toEqual(['q'])
		await store.removeTags(question.id, ['cynapse.handled'], 'bob')
		expect(await waitingOn('bob')).toEqual(['q'])
	})
})

describe('who follows a thread', () => {
	const unread = async (who: string) => (await store.unread(who)).map((u) => [u.handle, u.count])

	beforeEach(async () => {
		await store.createChannel({ handle: 'other', type: 't.work', title: 'Other', author: 'ann' })
	})

	it('counts, outside their channels, the replies to what someone wrote and the replies to those', async () => {
		const first = await say('bob', 'q')
		const answer = await say('ann', 'a', { parent: first.id })
		await say('carl', 'and', { parent: answer.id }, 'other')
		expect(await unread('bob')).toEqual([
			['other', 1],
			['work', 1],
		])
		await store.markRead('work', 'bob')
		await store.markRead('other', 'bob')
		expect(await unread('bob')).toEqual([])
	})

	it('does not count a sibling branch, nor a retracted or erased reply', async () => {
		const root = await say('ann', 'root')
		await say('bob', 'mine', { parent: root.id })
		await say('carl', 'sibling', { parent: root.id })
		const gone = await say('carl', 'gone', { parent: root.id })
		expect(await unread('bob')).toEqual([])
		const reply = await say('carl', 'to ann', { parent: root.id })
		await store.retractEntry(gone.id, 'carl')
		await store.eraseEntry(reply.id, 'carl')
		// The two that stand: mine and sibling.
		expect(await unread('ann')).toEqual([['work', 2]])
		await store.restoreEntry(gone.id, 'carl')
		expect(await unread('ann')).toEqual([['work', 3]])
	})

	it('counts a mention, and carries it on to the replies', async () => {
		const note = await say('ann', 'look', { mentions: ['dee'] })
		expect((await store.entry(note.id))?.mentions).toEqual(['dee'])
		expect(await unread('dee')).toEqual([['work', 1]])
		await say('bob', 'seen', { parent: note.id })
		expect(await unread('dee')).toEqual([['work', 2]])
	})

	it('reads no name out of a text', async () => {
		await say('ann', '@dee look')
		expect(await unread('dee')).toEqual([])
	})
})
