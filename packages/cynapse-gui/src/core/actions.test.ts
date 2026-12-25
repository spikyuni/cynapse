import { describe, expect, it } from 'vitest'
import { nth } from '../testing/nth.ts'
import { ActionError, answer, ruleOnDecision, rulings } from './actions.ts'
import { createFixtureStore } from './fixture.ts'
import { short } from './ids.ts'
import { id } from './memory-store.ts'
import { triage } from './triage.ts'

const RULINGS = ['truss.ratify', 'truss.override']

/** The fixture, with the truss mission's settled decision. */
async function world() {
	const store = await createFixtureStore()
	return { store, decision: await nth(store, 'truss-auth', 5) }
}

describe('answer', () => {
	it('replies to the asking entry and resolves the record', async () => {
		const store = await createFixtureStore()
		const asked = await nth(store, 'arb-auth-expiry', 3)
		const entry = await answer(store, { channel: 'arb-auth-expiry', key: 'escalation', body: '15 minutes.' })
		expect(entry).toMatchObject({ type: 'council.answer', author: id('council'), parent: asked })
		expect((await triage(store, id('council'))).needsInput.map((n) => n.handle)).toEqual(['m-token-refresh'])
	})

	it('records a picked option as the choice', async () => {
		const store = await createFixtureStore()
		const entry = await answer(store, {
			channel: 'arb-auth-expiry',
			key: 'escalation',
			body: '15 minutes',
			choice: '15 minutes',
		})
		expect(entry.data).toEqual({ choice: '15 minutes', question: 'Token expiry?' })
	})

	it('refuses a record that is not open for the Council', async () => {
		const store = await createFixtureStore()
		await expect(answer(store, { channel: 'm-login', key: 'nope', body: 'x' })).rejects.toThrow(/no open needs-input/)
	})
})

describe('ruleOnDecision', () => {
	it('ratifies a decision as a reply in its channel', async () => {
		const { store, decision } = await world()
		const entry = await ruleOnDecision(store, { ref: decision, ruling: 'ratify' })
		expect(entry).toMatchObject({
			type: 'truss.ratify',
			channel: 'truss-auth',
			parent: decision,
			author: id('council'),
		})
	})

	it('overrides a decision with the Council outcome', async () => {
		const { store, decision } = await world()
		const entry = await ruleOnDecision(store, { ref: decision, ruling: 'override', body: 'Exempt legacy clients.' })
		expect(entry).toMatchObject({ type: 'truss.override', body: 'Exempt legacy clients.' })
	})

	it('gives a ratify without a note a default body', async () => {
		const { store, decision } = await world()
		const entry = await ruleOnDecision(store, { ref: decision, ruling: 'ratify', body: ' ' })
		expect(entry.body).toBe('Ratified.')
	})

	it('refuses an override without the Council outcome', async () => {
		const { store, decision } = await world()
		await expect(ruleOnDecision(store, { ref: decision, ruling: 'override', body: '' })).rejects.toThrow(
			/needs the Council outcome/,
		)
	})

	it('rules on a decision only once', async () => {
		const { store, decision } = await world()
		const first = await ruleOnDecision(store, { ref: decision, ruling: 'ratify' })
		const second = ruleOnDecision(store, { ref: decision, ruling: 'override', body: 'No.' })
		await expect(second).rejects.toThrow(`already ratified in ${short(first.id)}`)
		await expect(second).rejects.toBeInstanceOf(ActionError)
		await expect(second).rejects.toMatchObject({ code: 'already_ruled' })
		expect(await store.search({ types: RULINGS })).toHaveLength(1)
	})

	it('refuses the loser of a race whose read missed the winning ruling', async () => {
		const { store, decision } = await world()
		await ruleOnDecision(store, { ref: decision, ruling: 'ratify' })
		// A read taken before the winner landed: it sees no ruling yet.
		const stale = { ...store, entries: async () => [], search: async () => [] }
		await expect(ruleOnDecision(stale, { ref: decision, ruling: 'override', body: 'No.' })).rejects.toThrow(
			expect.objectContaining({ code: 'already_ruled', message: expect.stringMatching(/ratified/) }),
		)
		expect(await store.search({ types: RULINGS })).toHaveLength(1)
	})

	it('rules in the namespace of the decision', async () => {
		const store = await createFixtureStore()
		const entry = await ruleOnDecision(store, { ref: await nth(store, 'm-login', 3), ruling: 'ratify' })
		expect(entry.type).toBe('sdd.ratify')
	})

	it('refuses to rule on something that is not a decision', async () => {
		const store = await createFixtureStore()
		await expect(ruleOnDecision(store, { ref: await nth(store, 'truss-auth', 1), ruling: 'ratify' })).rejects.toThrow(
			/not a decision/,
		)
	})

	it('refuses to rule on a retracted decision', async () => {
		const { store, decision } = await world()
		await store.retractEntry(decision, id('spec-writer'))
		await expect(ruleOnDecision(store, { ref: decision, ruling: 'ratify' })).rejects.toThrow(/was deleted/)
	})
})

describe('rulings', () => {
	it('maps each ruled decision in a channel to its ruling', async () => {
		const { store, decision } = await world()
		const ruling = await ruleOnDecision(store, { ref: decision, ruling: 'override', body: 'Exempt legacy.' })
		expect(await rulings(store, 'truss-auth')).toEqual({
			[decision]: { id: ruling.id, type: 'truss.override', author: id('council'), body: 'Exempt legacy.' },
		})
		expect(await rulings(store, 'm-login')).toEqual({})
	})
})
