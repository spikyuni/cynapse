import { describe, expect, it } from 'vitest'
import { nth } from '../testing/nth.ts'
import { createFixtureStore } from './fixture.ts'
import { members, waits } from './members.ts'
import { id } from './memory-store.ts'

describe('members', () => {
	it('lists members with role, cursor, and unread', async () => {
		const store = await createFixtureStore()
		const list = await members(store, 'm-login')
		expect(list.find((m) => m.participant === id('council'))).toEqual({
			participant: id('council'),
			role: 'owner',
			cursor: await nth(store, 'm-login', 3),
			unread: 3,
			kind: 'human',
		})
	})
})

describe('waits', () => {
	it('shows who waits on whom and why', async () => {
		const store = await createFixtureStore()
		const list = await waits(store)
		expect(list).toEqual(
			expect.arrayContaining([
				{
					waiter: id('builder'),
					on: id('council'),
					channel: 'm-token-refresh',
					entry: await nth(store, 'm-token-refresh', 2),
					kind: 'needs-input',
				},
				{
					waiter: id('spec-writer'),
					on: id('council'),
					channel: 'arb-auth-expiry',
					entry: await nth(store, 'arb-auth-expiry', 3),
					kind: 'needs-input',
				},
				{ waiter: 'arb-auth-expiry', on: 'test-writer', channel: 'arb-auth-expiry', kind: 'pending-answers' },
			]),
		)
		expect(list).toHaveLength(3)
	})

	it('narrows to one channel', async () => {
		expect(await waits(await createFixtureStore(), 'm-token-refresh')).toHaveLength(1)
	})
})
