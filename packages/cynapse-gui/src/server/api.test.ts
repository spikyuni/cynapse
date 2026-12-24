import { describe, expect, it } from 'vitest'
import { createFixtureStore } from '../core/fixture.ts'
import { nth } from '../testing/nth.ts'
import { createApi } from './api.ts'

const world = async () => {
	const store = await createFixtureStore()
	return { store, app: createApi(store) }
}
const api = async () => (await world()).app
const json = async (res: Response | Promise<Response>) => (await res).json()

describe('api', () => {
	it('serves triage for the Council', async () => {
		const body = await json((await api()).request('/api/triage'))
		expect(body.needsInput).toHaveLength(2)
		expect(body.arbitrations[0].waiting).toEqual(['test-writer'])
	})

	it('serves the channel tree', async () => {
		const body = await json((await api()).request('/api/tree'))
		expect(body.map((n: { handle: string }) => n.handle)).toContain('init-identity')
	})

	it('serves one channel with its members, waits, children, and pinned entries', async () => {
		const body = await json((await api()).request('/api/channels/truss-auth'))
		expect(body.channel.handle).toBe('truss-auth')
		expect(body.children.map((c: { handle: string }) => c.handle)).toEqual(['arb-auth-rotation', 'arb-auth-expiry'])
		expect(body.members.length).toBeGreaterThan(0)
		const { store, app } = await world()
		const login = await json(app.request('/api/channels/m-login'))
		expect(login.pinned.map((e: { id: string }) => e.id)).toEqual([await nth(store, 'm-login', 3)])
		expect(login.views).toEqual(['distilled'])
	})

	it('lists channels, optionally by type', async () => {
		const body = await json((await api()).request('/api/channels?type=sdd.mission-graph'))
		expect(body.map((s: { handle: string }) => s.handle)).toEqual(['graph-identity'])
	})

	it('refuses a second ruling with 409 and shows the first on the channel', async () => {
		const { store, app } = await world()
		const decision = await nth(store, 'truss-auth', 5)
		const rule = (ruling: string) =>
			app.request('/api/rule', {
				method: 'POST',
				body: JSON.stringify({ ref: decision, ruling, body: 'x' }),
				headers: { 'content-type': 'application/json' },
			})
		expect((await rule('ratify')).status).toBe(200)
		const again = await rule('override')
		expect(again.status).toBe(409)
		expect(await again.json()).toMatchObject({ code: 'already_ruled' })
		const info = await json(app.request('/api/channels/truss-auth'))
		expect(info.rulings[decision]).toMatchObject({ type: 'truss.ratify' })
	})

	it('404s an unknown channel', async () => {
		expect((await (await api()).request('/api/channels/nope')).status).toBe(404)
	})

	it('filters entries by view, type and tag', async () => {
		const app = await api()
		const distilled = await json(app.request('/api/channels/m-login/entries?view=distilled'))
		expect(distilled.map((e: { type: string }) => e.type)).toEqual(['sdd.decision', 'sdd.outcome'])
		const typed = await json(app.request('/api/channels/m-login/entries?types=sdd.review'))
		expect(typed).toHaveLength(1)
	})

	it('searches across channels', async () => {
		const { store, app } = await world()
		const body = await json(app.request('/api/search?types=truss.decision,sdd.decision'))
		expect(body.map((e: { channel: string; id: string }) => [e.channel, e.id])).toEqual([
			['m-login', await nth(store, 'm-login', 3)],
			['truss-auth', await nth(store, 'truss-auth', 5)],
		])
	})

	it('lists facets for filtering', async () => {
		const body = await json((await api()).request('/api/facets'))
		expect(body.types).toContain('truss.decision')
		expect(body.tags).toContain('topic:auth')
	})

	it('serves provenance and the mission graph at a step', async () => {
		const { store, app } = await world()
		const decision = await nth(store, 'truss-auth', 5)
		const trail = await json(app.request(`/api/provenance/${decision}`))
		expect(trail.arbitration.handle).toBe('arb-auth-rotation')
		const step = await nth(store, 'graph-identity', 11)
		const graph = await json(app.request(`/api/graph/graph-identity?at=${step}`))
		expect(graph.at).toBe(step)
		const found = await json(app.request(`/api/entries/${decision}`))
		expect(found).toMatchObject({ id: decision, channel: 'truss-auth' })
		expect((await app.request('/api/entries/memstore/999999')).status).toBe(404)
	})

	it('writes Council actions back as entries', async () => {
		const { store, app } = await world()
		const post = (path: string, body: unknown) =>
			app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
		expect((await post('/api/channels/m-login/read', {})).status).toBe(200)
		const triage = await json(app.request('/api/triage'))
		expect(triage.unread.find((u: { handle: string }) => u.handle === 'm-login')).toBeUndefined()

		const answered = await json(
			post('/api/answer', { channel: 'm-token-refresh', key: 'revocation', body: 'Whole family.' }),
		)
		expect(answered.type).toBe('council.answer')
		const ruled = await json(post('/api/rule', { ref: await nth(store, 'truss-auth', 5), ruling: 'ratify' }))
		expect(ruled.type).toBe('truss.ratify')
		expect((await post('/api/rule', { ref: await nth(store, 'truss-auth', 1), ruling: 'ratify' })).status).toBe(400)
	})
})
