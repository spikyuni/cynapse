import { describe, expect, it } from 'vitest'
import { createFixtureStore } from '../core/fixture.ts'
import { createMemoryStore, id } from '../core/memory-store.ts'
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

describe('the reader', () => {
	const post = (app: ReturnType<typeof createApi>, path: string, body: unknown) =>
		app.request(path, {
			method: 'POST',
			body: JSON.stringify(body),
			headers: { 'content-type': 'application/json' },
		})

	it('says nobody is registered as the reader, with the commands that register them', async () => {
		const body = await json(createApi(createMemoryStore()).request('/api/triage'))
		expect(body.noReader).toEqual({
			name: 'council',
			commands: [
				'cynapse participant register local:registrar --kind service --name local --self',
				'cynapse --as local participant register local:council --kind human --name council',
			],
		})
	})

	it('names the reader asked for, and the store named by --db', async () => {
		const app = createApi(createMemoryStore(), { participant: "Ada O'Neil", db: '/tmp/my stores/a.dna' })
		const body = await json(app.request('/api/triage'))
		expect(body.noReader.name).toBe("Ada O'Neil")
		expect(body.noReader.commands[1]).toBe(
			String.raw`cynapse --db '/tmp/my stores/a.dna' --as local participant register local:ada-o-neil --kind human --name 'Ada O'\''Neil'`,
		)
	})

	it('says nothing of it when the reader is registered', async () => {
		expect(await json((await api()).request('/api/triage'))).not.toHaveProperty('noReader')
	})

	it('refuses writes while the reader is not registered, naming them', async () => {
		const app = createApi(createMemoryStore(), { participant: 'ada' })
		for (const [path, body] of [
			['/api/answer', { channel: 'x', key: 'k', body: 'yes' }],
			['/api/channels/x/read', {}],
		] as const) {
			const res = await post(app, path, body)
			expect(res.status).toBe(400)
			expect(await res.json()).toEqual({
				error: 'no participant is named "ada"; register it with `cynapse participant register`',
			})
		}
	})

	it('reads and writes as the participant asked for', async () => {
		const store = await createFixtureStore()
		await store.append('coord', { author: id('operator'), type: 'coord.message', body: 'hi' })
		const app = createApi(store, { participant: 'builder' })
		const ask = await store.append('coord', { author: id('operator'), type: 'sdd.needs-input', body: 'which?' })
		await store.setState(
			'coord',
			{ key: 'which', type: 'needs-input', status: 'open', participant: id('builder'), entryId: ask.id },
			id('operator'),
		)
		const triage = await json(app.request('/api/triage'))
		expect(triage.needsInput.map((n: { entry: string }) => n.entry)).toEqual([ask.id])
		const answered = await json(post(app, '/api/answer', { channel: 'coord', key: 'which', body: 'this' }))
		expect(answered.author).toBe(id('builder'))
		const decision = await nth(store, 'truss-auth', 5)
		const ruled = await json(post(app, '/api/rule', { ref: decision, ruling: 'ratify' }))
		expect(ruled.author).toBe(id('builder'))
	})
})

describe('answering a wait', () => {
	const post = (app: ReturnType<typeof createApi>, body: unknown) =>
		app.request('/api/answer', {
			method: 'POST',
			body: JSON.stringify(body),
			headers: { 'content-type': 'application/json' },
		})
	const asking = async (type = 'coord.message') => {
		const { store, app } = await world()
		const ask = await store.append('coord', { author: id('builder'), type, body: 'Ship?', awaits: [id('council')] })
		return { store, app, ask }
	}

	it('replies to the entry, which ends the wait', async () => {
		const { store, app, ask } = await asking()
		const res = await post(app, { channel: 'coord', entry: ask.id, body: 'yes' })
		expect(res.status).toBe(200)
		expect(await res.json()).toMatchObject({ type: 'council.answer', parent: ask.id, author: id('council') })
		expect(await store.awaiting(id('council'))).toEqual([])
		const triage = await json(app.request('/api/triage'))
		expect(triage.needsInput.map((n: { entry: string }) => n.entry)).not.toContain(ask.id)
	})

	it('resolves the needs-input state on the same entry too', async () => {
		const { store, app, ask } = await asking('sdd.needs-input')
		await store.setState(
			'coord',
			{ key: 'ship', type: 'needs-input', status: 'open', participant: id('council'), entryId: ask.id },
			id('builder'),
		)
		expect((await post(app, { channel: 'coord', entry: ask.id, body: 'yes' })).status).toBe(200)
		expect(await store.states({ channel: 'coord', type: 'needs-input', status: 'open' })).toEqual([])
	})

	it('refuses an entry that waits for no answer from the reader', async () => {
		const { app, ask } = await asking()
		await post(app, { channel: 'coord', entry: ask.id, body: 'yes' })
		const again = await post(app, { channel: 'coord', entry: ask.id, body: 'no' })
		expect(again.status).toBe(400)
	})
})
