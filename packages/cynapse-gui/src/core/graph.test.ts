import { describe, expect, it } from 'vitest'
import { createFixtureStore } from './fixture.ts'
import { foldGraph } from './graph.ts'
import { id } from './memory-store.ts'

const graphEntries = async () => (await createFixtureStore()).entries('graph-identity')

describe('foldGraph', () => {
	it('derives node status from claims, retirements and the frontier', async () => {
		const graph = foldGraph(await graphEntries())
		const status = Object.fromEntries(graph.nodes.map((n) => [n.id, n.status]))
		expect(status).toEqual({
			login: 'retired',
			refresh: 'claimed',
			audit: 'ready',
			revocation: 'blocked',
			sso: 'blocked',
		})
		expect(graph.nodes.find((n) => n.id === 'refresh')).toMatchObject({ by: 'builder', channel: 'm-token-refresh' })
	})

	it('carries why a node is ready or held, and tombstones', async () => {
		const store = await createFixtureStore()
		await store.append('graph-identity', {
			author: id('operator'),
			type: 'sdd.graph.tombstone',
			body: 'sso dropped',
			data: { node: 'sso', reason: 'out of scope' },
		})
		const graph = foldGraph(await store.entries('graph-identity'))
		expect(graph.nodes.find((n) => n.id === 'audit')?.why).toBe('RAW predecessor login retired')
		expect(graph.nodes.find((n) => n.id === 'sso')).toMatchObject({ status: 'tombstoned', outcome: 'out of scope' })
	})

	it('shows an operation as open rather than blocked', async () => {
		const store = await createFixtureStore()
		await store.append('graph-identity', {
			author: id('planner'),
			type: 'sdd.graph.node',
			body: 'op',
			data: { node: 'op-identity', kind: 'operation', title: 'Identity', status: 'open' },
		})
		expect(foldGraph(await store.entries('graph-identity')).nodes.at(-1)?.status).toBe('open')
	})

	it('keeps the edge kind', async () => {
		expect(foldGraph(await graphEntries()).edges).toContainEqual({ from: 'login', to: 'refresh', kind: 'RAW' })
	})

	it('steps back through history by entry id', async () => {
		const entries = await graphEntries()
		const firstFrontier = entries.find((e) => e.type === 'sdd.graph.frontier')?.id
		const graph = foldGraph(entries, firstFrontier)
		expect(graph.nodes.find((n) => n.id === 'login')?.status).toBe('ready')
		expect(graph.nodes.find((n) => n.id === 'refresh')?.status).toBe('blocked')
		expect(graph.at).toBe(firstFrontier)
		expect(graph.steps.at(-1)).toBe(entries.at(-1)?.id)
	})

	it('layers nodes by longest dependency path', async () => {
		const layer = Object.fromEntries(foldGraph(await graphEntries()).nodes.map((n) => [n.id, n.layer]))
		expect(layer).toEqual({ login: 0, refresh: 1, audit: 1, revocation: 2, sso: 3 })
	})
})
