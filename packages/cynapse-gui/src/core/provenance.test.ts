import { describe, expect, it } from 'vitest'
import { nth } from '../testing/nth.ts'
import { createFixtureStore } from './fixture.ts'
import { id } from './memory-store.ts'
import type { Entry } from './model.ts'
import { payloadIdRefs, provenance } from './provenance.ts'

const places = (entries: Entry[] | undefined) => entries?.map((e) => [e.channel, e.id])

describe('provenance', () => {
	it('walks a decision to its anchor, arbitration transcript, and contributions', async () => {
		const store = await createFixtureStore()
		const trail = await provenance(store, await nth(store, 'truss-auth', 5))
		expect(trail?.decision.type).toBe('truss.decision')
		expect(trail?.anchor?.type).toBe('truss.arbitration-needed')
		expect(trail?.arbitration?.handle).toBe('arb-auth-rotation')
		expect(trail?.transcript.map((e) => e.type)).toEqual([
			'truss.answer.agree',
			'truss.answer.agree',
			'truss.answer.yield',
		])
		expect(places(trail?.contributions)).toEqual([
			['truss-auth', await nth(store, 'truss-auth', 1)],
			['truss-auth', await nth(store, 'truss-auth', 2)],
		])
	})

	it('follows contribution ids in the anchor payload', async () => {
		const store = await createFixtureStore()
		const contribution = await nth(store, 'truss-auth', 3)
		const anchor = await store.append('truss-auth', {
			author: id('impl-writer'),
			type: 'truss.arbitration-needed',
			body: 'again',
			data: { contributions: [contribution] },
		})
		const decision = await store.append('truss-auth', {
			author: id('spec-writer'),
			type: 'truss.decision',
			body: 'd',
			parent: anchor.id,
		})
		const trail = await provenance(store, decision.id)
		expect(places(trail?.contributions)).toEqual([['truss-auth', contribution]])
		expect(trail?.idRefs).toEqual({ [contribution]: 'truss-auth' })
	})

	it('gives a decision without arbitration just its replies', async () => {
		const store = await createFixtureStore()
		const trail = await provenance(store, await nth(store, 'm-login', 3))
		expect(trail?.arbitration).toBeUndefined()
		expect(trail?.replies.map((e) => e.id)).toEqual([await nth(store, 'm-login', 4), await nth(store, 'm-login', 5)])
	})

	it('is undefined for an unknown entry', async () => {
		expect(await provenance(await createFixtureStore(), 'memstore/999999')).toBeUndefined()
	})
})

describe('payloadIdRefs', () => {
	it('names the channel of each entry id in a payload or refs', async () => {
		const store = await createFixtureStore()
		const target = await nth(store, 'truss-auth', 2)
		const other = await nth(store, 'truss-auth', 1)
		const entry = await store.append('coord', {
			author: id('operator'),
			type: 'coord.message',
			body: 'see',
			refs: [other, 'gh:spikyuni/cynapse#1'],
			data: { from: target, many: [target, 'not-an-id', 'memstore/999999'], level: 'patch' },
		})
		expect(await payloadIdRefs(store, [entry])).toEqual({ [target]: 'truss-auth', [other]: 'truss-auth' })
	})
})
