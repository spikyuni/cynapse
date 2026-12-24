import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { openStore, seed } from 'cynapse'
import { beforeAll, describe, expect, it } from 'vitest'
import { createApi } from './api.ts'
import { openGuiStore } from './store.ts'

let dir: string
let db: string

beforeAll(async () => {
	// Inside the run's own DNA folder, which the global setup removes after stopping the
	// services. Removing the store here first would leave its service running.
	dir = mkdtempSync(join(process.env.CYNAPSE_HOME ? dirname(process.env.CYNAPSE_HOME) : tmpdir(), 'store-'))
	db = join(dir, 'cynapse.dna')
	const store = openStore({ path: db })
	await seed(store)
	await store.close()
})

describe('openGuiStore', () => {
	it('opens the cynapse store named by CYNAPSE_GUI_DB', async () => {
		const { store, label } = openGuiStore({ CYNAPSE_GUI_DB: db })
		expect(label).toBe(db)
		expect((await store.getChannel('graph-agent-comms'))?.type).toBe('sdd.mission-graph')
	})

	it('explains how to get a store when there is none', () => {
		expect(() => openGuiStore({ CYNAPSE_GUI_DB: join(dir, 'missing.dna') })).toThrow(/`pnpm seed`/)
	})
})

describe('the API on the seed store', () => {
	const api = () => createApi(openGuiStore({ CYNAPSE_GUI_DB: db }).store)
	const json = async (path: string) => (await api().request(path)).json()

	it('triages what needs the Council', async () => {
		const triage = await json('/api/triage')
		expect(triage.needsInput.map((n: { handle: string }) => n.handle).sort()).toEqual([
			'm-channel-ids',
			'truss-pagination-arb-2',
		])
		expect(triage.arbitrations).toEqual([
			expect.objectContaining({ handle: 'truss-pagination-arb-2', state: 'escalated', split: true }),
		])
	})

	it('follows a truss decision to its arbitration and contributions', async () => {
		const [decision] = await json('/api/search?types=truss.decision')
		const trail = await json(`/api/provenance/${decision.id}`)
		expect(trail.arbitration.handle).toBe('truss-pagination-arb-1')
		expect(trail.contributions.length).toBeGreaterThan(0)
	})

	it('folds the mission graph', async () => {
		const graph = await json('/api/graph/graph-agent-comms')
		const status = Object.fromEntries(graph.nodes.map((n: { id: string; status: string }) => [n.id, n.status]))
		expect(status).toMatchObject({ 'op-store': 'open', 'm-channel-ids': 'claimed', 'm-dm-dedup': 'tombstoned' })
	})

	it('lists what waits for the Council, and answering it ends the wait', async () => {
		const store = openGuiStore({ CYNAPSE_GUI_DB: db }).store
		const app = createApi(store)
		const { council, items } = await json('/api/participants')
		const author = items.find((p: { id: string }) => p.id !== council).id
		const ask = await store.append('graph-agent-comms', {
			author,
			type: 'sdd.note',
			body: 'Ship it?',
			awaits: [council],
		})
		const waiting = async () =>
			(await (await app.request('/api/triage')).json()).needsInput.map((n: { entry: string }) => n.entry)
		expect(await waiting()).toContain(ask.id)
		const res = await app.request('/api/answer', {
			method: 'POST',
			body: JSON.stringify({ channel: 'graph-agent-comms', entry: ask.id, body: 'yes' }),
			headers: { 'content-type': 'application/json' },
		})
		expect(res.status).toBe(200)
		expect(await waiting()).not.toContain(ask.id)
	})
})
