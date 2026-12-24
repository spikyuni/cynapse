import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openStore } from '../store/open.js'
import type { Store } from '../store/types.js'
import { removeTemp, tempDir } from '../testing/temp.js'
import { type SeedSummary, seed } from './seed.js'

let dir: string
let store: Store

// One seeded world serves every test: they only read it.
beforeAll(async () => {
	dir = tempDir('cynapse-seed-')
	store = openStore({ path: join(dir, 'seed.dna') })
	summary = await seed(store)
}, 120_000)

let summary: SeedSummary

afterAll(async () => {
	await store.close()
	removeTemp(dir)
})

describe(seed.name, () => {
	it('builds the SDD hierarchy as anchored child channels', async () => {
		const [initiative] = await store.tree('init-agent-comms')
		expect(initiative?.children.map((c) => c.channel.handle)).toEqual(['epic-store', 'epic-viewer'])
		expect(initiative?.children[0]?.children.map((c) => c.channel.handle)).toEqual(['m-seq-order', 'm-channel-ids'])
		const mission = await store.getChannel('m-seq-order')
		expect((await store.entry(mission?.anchor?.entryId as string))?.type).toBe('sdd.mission.opened')
	})

	it('reconciles one mission with a distilled view over its raw ledger', async () => {
		expect((await store.getChannel('m-seq-order'))?.lifecycle).toBe('reconciled')
		const raw = await store.entries('m-seq-order')
		const distilled = await store.entries('m-seq-order', { view: 'distilled' })
		expect(distilled.length).toBeGreaterThan(0)
		expect(distilled.length).toBeLessThan(raw.length)
		expect(new Set(distilled.map((e) => e.type))).toEqual(
			new Set(['sdd.leash', 'sdd.gate', 'sdd.decision', 'sdd.followup', 'sdd.strategy', 'cynapse.summary']),
		)
	})

	it('records the mission graph so the frontier can be replayed', async () => {
		const types = new Set((await store.entries('graph-agent-comms')).map((e) => e.type))
		for (const type of [
			'sdd.graph.node',
			'sdd.graph.edge',
			'sdd.graph.frontier',
			'sdd.graph.claim',
			'sdd.graph.retire',
		]) {
			expect(types).toContain(type)
		}
	})

	it('writes each truss decision back to the mission, pointing at its arbitration anchor', async () => {
		const arbitration = await store.getChannel('truss-pagination-arb-1')
		const decision = (await store.entries('truss-pagination', { types: ['truss.decision'] }))[0]
		expect(decision?.parent).toBe(arbitration?.anchor?.entryId)
		expect(arbitration?.members.map((m) => m.role)).toContain('elector')
		const answers = (await store.search({ types: ['truss.answer.*'] })).map((e) => e.type)
		expect(new Set(answers)).toEqual(
			new Set(['truss.answer.agree', 'truss.answer.disagree', 'truss.answer.yield', 'truss.answer.request-recess']),
		)
	})

	it('registers everyone who acts in it, so each resolves by name', async () => {
		const people = await store.participants()
		for (const name of ['council', 'sdd-conductor', 'pod-store', 'git-watch']) {
			expect((await store.resolveAddress(name)).channel?.owner).toBeDefined()
		}
		const ids = new Set(people.map((p) => p.id))
		expect((await store.search()).filter((e) => !ids.has(e.author))).toEqual([])
	})

	it('leaves decisions pending and items unread for the Council', async () => {
		const council = (await store.resolveAddress('council')).participant.id
		const open = await store.states({ type: 'needs-input', status: 'open', participant: council })
		const handles = await Promise.all(open.map(async (s) => (await store.getChannel(s.channelId))?.handle))
		expect(handles.sort()).toEqual(['m-channel-ids', 'truss-pagination-arb-2'])
		expect(summary.councilUnread).toBeGreaterThan(0)
		expect((await store.states({ type: 'pending-answers' })).length).toBeGreaterThan(0)
	})
})
