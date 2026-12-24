import { describe, expect, it } from 'vitest'
import { nth } from '../testing/nth.ts'
import { createFixtureStore } from './fixture.ts'
import { createMemoryStore, id } from './memory-store.ts'
import { triage } from './triage.ts'

describe('triage', () => {
	it('lists what awaits the Council with the entry that asked', async () => {
		const store = await createFixtureStore()
		const result = await triage(store, id('council'))
		expect(result.needsInput.map((n) => [n.handle, n.entry])).toEqual([
			['m-token-refresh', await nth(store, 'm-token-refresh', 2)],
			['arb-auth-expiry', await nth(store, 'arb-auth-expiry', 3)],
		])
		expect(result.needsInput[1]).toMatchObject({ type: 'truss.escalation', author: id('spec-writer') })
	})

	it('lists pending arbitrations with whose answer is missing', async () => {
		const store = await createFixtureStore()
		const result = await triage(store, id('council'))
		expect(result.arbitrations).toEqual([
			expect.objectContaining({
				handle: 'arb-auth-expiry',
				state: 'escalated',
				waiting: ['test-writer'],
				anchor: { handle: 'truss-auth', entry: await nth(store, 'truss-auth', 6) },
			}),
		])
	})

	it('keeps an open arbitration whose answers are in but split', async () => {
		const store = await createFixtureStore()
		await store.setState(
			'arb-auth-expiry',
			{ key: 'answers', type: 'pending-answers', status: 'resolved', value: { waiting: [], split: true } },
			id('spec-writer'),
		)
		expect((await triage(store, id('council'))).arbitrations).toEqual([
			expect.objectContaining({ handle: 'arb-auth-expiry', waiting: [], split: true }),
		])
	})

	it('carries the question and options a needs-input offers', async () => {
		const [, escalation] = (await triage(await createFixtureStore(), id('council'))).needsInput
		expect(escalation).toMatchObject({ question: 'Token expiry?', options: ['15 minutes', '60 minutes'] })
	})

	it('counts unread per channel, most unread first', async () => {
		const result = await triage(await createFixtureStore(), id('council'))
		const counts = result.unread.map((u) => u.count)
		expect(counts).toEqual([...counts].sort((a, b) => b - a))
		expect(result.unread.find((u) => u.handle === 'm-login')?.count).toBe(3)
	})

	it('is empty for a quiet store', async () => {
		const store = createMemoryStore()
		await store.registerParticipant({ key: 'test:council', kind: 'human', name: 'council' })
		expect(await triage(store, id('council'))).toEqual({ needsInput: [], arbitrations: [], unread: [] })
	})
})
