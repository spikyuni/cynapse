import type { Entry, ParticipantKind, Store } from '../store/types.js'

/** Who acts in the example world. Each is registered under its name, so `--as council` works. */
const PARTICIPANTS: [name: string, kind: ParticipantKind][] = [
	['council', 'human'],
	['sdd-conductor', 'agent'],
	['sdd-spec-judge', 'agent'],
	['sdd-impl-judge', 'agent'],
	['sdd-scanner', 'agent'],
	['operator', 'agent'],
	['pod-store', 'agent'],
	['pod-viewer', 'agent'],
	['wf-feature-delivery', 'agent'],
	['wf-docs-update', 'agent'],
	['wf-design', 'agent'],
	['wf-release', 'agent'],
	['truss-ledger', 'service'],
	['ci', 'service'],
	['git-watch', 'service'],
]

export interface SeedSummary {
	participants: number
	channels: { handle: string; type: string; lifecycle: string; entries: number }[]
	entries: number
	openNeedsInput: number
	councilUnread: number
}

/**
 * Builds a navigable example world: an SDD work hierarchy, an SDD mission graph, a
 * cyber-truss mission with arbitration, agent coordination, a change feed, and a DM,
 * with unread items and pending decisions waiting for the Council. DNA records each write at
 * the time it is made.
 */
export async function seed(library: Store): Promise<SeedSummary> {
	const ids = await register(library)
	const store = byName(library, ids)
	const w = new World(store)

	await seedWorkHierarchy(w)
	await seedMissionGraph(w)
	await seedTruss(w)
	await seedCoordination(w)
	await seedFeed(w)
	await seedDm(w)

	const channels = await store.listChannels()
	return {
		participants: (await store.participants()).length,
		channels: channels.map((c) => ({
			handle: c.handle,
			type: c.type,
			lifecycle: c.lifecycle,
			entries: c.stats.entries,
		})),
		entries: channels.reduce((sum, c) => sum + c.stats.entries, 0),
		openNeedsInput: (await store.states({ type: 'needs-input', status: 'open' })).length,
		councilUnread: (await store.unread('council')).reduce((sum, u) => sum + u.count, 0),
	}
}

/** Registers everyone, under a registrar of the seed's own, and returns their ids by name. */
async function register(store: Store): Promise<Map<string, string>> {
	const registrar = await store.registerParticipant({ key: 'seed:registrar', kind: 'service', name: 'seed' })
	const ids = new Map<string, string>()
	for (const [name, kind] of PARTICIPANTS) {
		const { participant } = await store.registerParticipant({
			key: `seed:${name}`,
			kind,
			name,
			registeredBy: registrar.participant.id,
		})
		ids.set(name, participant.id)
	}
	return ids
}

/**
 * The store taking the seed's names where it takes ids, so the script below reads as who did
 * what. It covers only the calls the seed makes.
 */
function byName(store: Store, ids: Map<string, string>) {
	const id = (name: string) => {
		const found = ids.get(name)
		if (!found) throw new Error(`the seed has no participant "${name}"`)
		return found
	}
	const named = <T extends { participant?: string }>(input: T): T =>
		input.participant ? { ...input, participant: id(input.participant) } : input
	return {
		createChannel: (input) => store.createChannel({ ...input, author: id(input.author) }),
		addMember: (ref, participant, role, author) => store.addMember(ref, id(participant), role, id(author)),
		addRef: (ref, contextRef, author) => store.addRef(ref, contextRef, id(author)),
		append: (ref, input) => store.append(ref, { ...input, author: id(input.author) }),
		pin: (entryId, author) => store.pin(entryId, id(author)),
		defineView: (ref, name, filter, author) => store.defineView(ref, name, filter, id(author)),
		setLifecycle: (ref, lifecycle, author) => store.setLifecycle(ref, lifecycle, id(author)),
		setState: (ref, input, author) => store.setState(ref, named(input), id(author)),
		states: (query?) => store.states(query && named(query)),
		markRead: (ref, participant, entryId?) => store.markRead(ref, id(participant), entryId),
		unread: (participant) => store.unread(id(participant)),
		entries: (ref, query?) => store.entries(ref, query),
		listChannels: (query?) => store.listChannels(query),
		participants: (query?) => store.participants(query),
	} satisfies Partial<Store>
}

type SeedStore = ReturnType<typeof byName>

/** Thin helpers so the seed reads as a script of what happened. */
class World {
	constructor(readonly store: SeedStore) {}

	post(
		channel: string,
		author: string,
		type: string,
		body = '',
		extra: { data?: Record<string, unknown>; tags?: string[]; refs?: string[]; parent?: string } = {},
	): Promise<Entry> {
		return this.store.append(channel, { author, type, body, ...extra })
	}

	async members(channel: string, author: string, members: [participant: string, role: string][]): Promise<void> {
		for (const [participant, role] of members) await this.store.addMember(channel, participant, role, author)
	}

	async context(channel: string, author: string, refs: string[]): Promise<void> {
		for (const ref of refs) await this.store.addRef(channel, ref, author)
	}
}

// ── SDD work hierarchy ────────────────────────────────────────────────────────

async function seedWorkHierarchy(w: World): Promise<void> {
	const { store } = w
	await store.createChannel({
		handle: 'init-agent-comms',
		type: 'sdd.initiative',
		title: 'Agent communication layer',
		purpose: 'Give agents a persisted communication layer: ledgers, discussions, coordination, change feeds.',
		author: 'council',
		conventions: ['sdd.work-hierarchy', 'cynapse.channel-briefing'],
	})
	await w.members('init-agent-comms', 'council', [
		['council', 'owner'],
		['sdd-conductor', 'conductor'],
		['operator', 'dispatcher'],
	])
	await w.context('init-agent-comms', 'council', ['gh:spikyuni/cynapse', 'gh:cyberuni/cyberlegion#20'])
	await w.post(
		'init-agent-comms',
		'council',
		'sdd.note',
		'Extract messaging out of cyberlegion into cynapse. Two epics: the store, and a viewer the Council can read decisions in.',
	)

	// Epic: persisted store
	const storeAnchor = await w.post('init-agent-comms', 'sdd-conductor', 'sdd.epic.opened', 'Epic: persisted store', {
		data: { epic: 'epic-store', title: 'Persisted store' },
		refs: ['gh:spikyuni/cynapse#16'],
	})
	await store.createChannel({
		handle: 'epic-store',
		type: 'sdd.epic',
		title: 'Persisted store',
		purpose: 'Channels of immutable entries on stock SQLite, with owner-assigned seq.',
		author: 'sdd-conductor',
		anchor: storeAnchor.id,
		conventions: ['sdd.work-hierarchy'],
	})
	await w.members('epic-store', 'sdd-conductor', [
		['sdd-conductor', 'conductor'],
		['pod-store', 'pod'],
		['council', 'approver'],
	])
	await w.context('epic-store', 'sdd-conductor', ['gh:spikyuni/cynapse#16'])

	// Epic: viewer
	const viewerAnchor = await w.post('init-agent-comms', 'sdd-conductor', 'sdd.epic.opened', 'Epic: Cortex viewer', {
		data: { epic: 'epic-viewer', title: 'Cortex viewer' },
		refs: ['gh:spikyuni/cynapse#17'],
	})
	await store.createChannel({
		handle: 'epic-viewer',
		type: 'sdd.epic',
		title: 'Cortex viewer',
		purpose: 'A web viewer where the Council inspects conversations and decisions.',
		author: 'sdd-conductor',
		anchor: viewerAnchor.id,
	})
	await w.members('epic-viewer', 'sdd-conductor', [
		['sdd-conductor', 'conductor'],
		['pod-viewer', 'pod'],
		['council', 'approver'],
	])

	await seedReconciledMission(w)
	await seedPausedMission(w)
	await seedViewerMission(w)

	// The Council has read the initiative, and the store epic up to its first mission.
	await store.markRead('init-agent-comms', 'council')
	const [firstMission] = await store.entries('epic-store', { types: ['sdd.mission.opened'] })
	await store.markRead('epic-store', 'council', firstMission?.id)
}

/** A finished mission: raw ledger is every entry, distilled ledger is a view, state `reconciled`. */
async function seedReconciledMission(w: World): Promise<void> {
	const { store } = w
	const anchor = await w.post(
		'epic-store',
		'sdd-conductor',
		'sdd.mission.opened',
		'Mission: assign seq under the write lock',
		{
			data: { mission: 'm-seq-order', cr: 'github-18' },
			refs: ['gh:spikyuni/cynapse#18'],
		},
	)
	await store.createChannel({
		handle: 'm-seq-order',
		type: 'sdd.mission',
		title: 'Assign seq under the write lock',
		purpose: 'seq is assigned inside BEGIN IMMEDIATE as the channel’s last seq + 1; no daemon.',
		author: 'sdd-conductor',
		anchor: anchor.id,
		conventions: ['sdd.mission-ledger', 'sdd.leash'],
	})
	const m = 'm-seq-order'
	await w.members(m, 'sdd-conductor', [
		['sdd-conductor', 'conductor'],
		['pod-store', 'producer'],
		['sdd-spec-judge', 'spec-judge'],
		['sdd-impl-judge', 'impl-judge'],
		['council', 'approver'],
	])
	await w.context(m, 'sdd-conductor', ['gh:spikyuni/cynapse#18', 'gh:spikyuni/cynapse:feat/seq-order'])

	await w.post(m, 'sdd-conductor', 'sdd.leash', 'Leash auto-spec, derived from blast medium.', {
		data: { leash: 'auto-spec', by: 'derived', blast: 'medium', approach: ['no-spike', 'worktree'] },
	})
	await w.post(
		m,
		'pod-store',
		'sdd.note',
		'Draft spec: seq contiguous per channel under 10+ concurrent writers; UUIDv7 ids are idempotency keys.',
	)
	const judge1 = await w.post(
		m,
		'sdd-spec-judge',
		'sdd.judge',
		'Iteration 1: oracle FAIL (no gap-detection scenario), builder PASS, architect FAIL (daemon implied).',
		{
			data: { iteration: 1, oracle: 'fail', builder: 'pass', architect: 'fail', aligned: false },
			tags: ['sdd.remediation'],
		},
	)
	await w.post(m, 'pod-store', 'sdd.note', 'Remediated: added gap-detection scenario; removed the daemon wording.', {
		parent: judge1.id,
	})
	await w.post(m, 'sdd-spec-judge', 'sdd.judge', 'Iteration 2: ALIGNED true, additive 8 scenarios.', {
		data: { iteration: 2, oracle: 'pass', builder: 'pass', architect: 'pass', aligned: true, additive: 8 },
		parent: judge1.id,
	})
	await w.post(m, 'sdd-conductor', 'sdd.gate', 'Spec gate: approve (self-asserted within leash).', {
		data: {
			gate: 'spec',
			verdict: 'approve',
			by: 'agent',
			cause: 'dimension',
			frozen: ['seq-order.feature'],
			why: 'aligned on iteration 2; all scenarios additive',
		},
	})

	// A question that needed the Council, answered and resolved.
	const escalation = await w.post(
		m,
		'sdd-conductor',
		'sdd.escalation',
		'Should a channel’s seq survive a compaction, or restart? Compaction is a retention step, so this touches the hard floor.',
		{ data: { floor: 'consent' }, tags: ['council.attention'] },
	)
	await store.setState(
		m,
		{ key: 'compaction-seq', type: 'needs-input', status: 'open', participant: 'council', entryId: escalation.id },
		'sdd-conductor',
	)
	await w.post(
		m,
		'council',
		'council.answer',
		'seq never restarts. A compaction records the removed range so readers can tell it from a gap.',
		{
			parent: escalation.id,
		},
	)
	await store.setState(
		m,
		{ key: 'compaction-seq', type: 'needs-input', status: 'resolved', participant: 'council', entryId: escalation.id },
		'council',
	)
	const decision = await w.post(
		m,
		'sdd-conductor',
		'sdd.decision',
		'seq is monotonic for the life of a channel; compaction records removed ranges.',
		{
			refs: [escalation.id],
			tags: ['sdd.criteria'],
		},
	)

	await w.post(
		m,
		'pod-store',
		'sdd.note',
		'Implementation up: BEGIN IMMEDIATE + MAX(seq)+1; load test 12 writers × 200 clean.',
		{
			refs: ['gh:spikyuni/cynapse#19'],
		},
	)
	await w.post(m, 'sdd-impl-judge', 'sdd.judge', 'Impl: 8/8 scenarios pass; integrity_check ok.', {
		data: { gate: 'impl', scenarios: { pass: 8, fail: 0 } },
	})
	await w.post(m, 'sdd-conductor', 'sdd.gate', 'Impl gate: approve.', {
		data: {
			gate: 'impl',
			verdict: 'approve',
			by: 'council',
			cause: 'ceiling',
			why: 'leash auto-spec stops at impl gate',
		},
		refs: ['gh:spikyuni/cynapse#19'],
	})
	await w.post(
		m,
		'sdd-conductor',
		'sdd.followup',
		'Backlog: busy_timeout is fixed at 10s; make it configurable per store.',
		{
			data: { class: 'backlog' },
			refs: ['gh:spikyuni/cynapse#21'],
		},
	)
	await w.post(
		m,
		'sdd-scanner',
		'sdd.strategy',
		'Ship: missions touching the order owner should always carry a load-test scenario.',
		{
			data: { ratified: false, distills: 'github-18', disposition: 'open', recommendation: 'ship' },
		},
	)
	const summary = await w.post(
		m,
		'sdd-conductor',
		'cynapse.summary',
		'Merged as #19. seq assigned under BEGIN IMMEDIATE; monotonic for the channel’s life (Council, compaction). One backlog followup (#21). Scanner recommends a load-test rule.',
		{ refs: ['gh:spikyuni/cynapse#19'] },
	)
	await store.pin(summary.id, 'sdd-conductor')
	await store.pin(decision.id, 'sdd-conductor')
	await store.defineView(
		m,
		'distilled',
		{ types: ['sdd.leash', 'sdd.gate', 'sdd.decision', 'sdd.followup', 'sdd.strategy', 'cynapse.summary'] },
		'sdd-scanner',
	)
	await store.setLifecycle(m, 'reconciled', 'sdd-scanner')
	await w.post('epic-store', 'sdd-conductor', 'sdd.mission.retired', 'm-seq-order merged (#19) and reconciled.', {
		refs: [anchor.id, 'gh:spikyuni/cynapse#19'],
		parent: anchor.id,
	})
	await store.markRead(m, 'council')
}

/** An in-flight mission paused at the spec gate, waiting on the Council. */
async function seedPausedMission(w: World): Promise<void> {
	const { store } = w
	const anchor = await w.post(
		'epic-store',
		'sdd-conductor',
		'sdd.mission.opened',
		'Mission: channel identity and handles',
		{
			data: { mission: 'm-channel-ids', cr: 'github-22' },
			refs: ['gh:spikyuni/cynapse#22'],
		},
	)
	await store.createChannel({
		handle: 'm-channel-ids',
		type: 'sdd.mission',
		title: 'Channel identity and renameable handles',
		purpose: 'UUIDv5 for anchored and keyed channels, UUIDv7 otherwise; handles rename with aliases.',
		author: 'sdd-conductor',
		anchor: anchor.id,
		conventions: ['sdd.mission-ledger', 'sdd.leash'],
	})
	const m = 'm-channel-ids'
	await w.members(m, 'sdd-conductor', [
		['sdd-conductor', 'conductor'],
		['pod-store', 'producer'],
		['sdd-spec-judge', 'spec-judge'],
		['council', 'approver'],
	])
	await w.context(m, 'sdd-conductor', ['gh:spikyuni/cynapse#22'])
	await w.post(m, 'sdd-conductor', 'sdd.leash', 'Leash auto-spec.', {
		data: { leash: 'auto-spec', by: 'derived', blast: 'high', approach: ['spike', 'worktree'] },
	})
	await store.markRead(m, 'council')
	await w.post(
		m,
		'pod-store',
		'sdd.note',
		'Spike: deriving ids makes concurrent opens converge; handle collisions still need a rule.',
		{
			tags: ['sdd.spike'],
		},
	)
	await w.post(
		m,
		'sdd-spec-judge',
		'sdd.judge',
		'Round 3: ALIGNED; but where the handle namespace lives is a placement question.',
		{
			data: { iteration: 3, aligned: true },
		},
	)
	const gate = await w.post(
		m,
		'sdd-conductor',
		'sdd.gate',
		'Spec gate: pause. Placement of the handle namespace needs the Council.',
		{
			data: {
				gate: 'spec',
				verdict: 'pause',
				by: 'agent',
				cause: 'council-placement',
				why: 'per-project or global handle namespace is a Council placement call',
			},
			tags: ['council.attention'],
			refs: ['gh:spikyuni/cynapse#22'],
		},
	)
	await store.setState(
		m,
		{
			key: 'handle-namespace',
			type: 'needs-input',
			status: 'open',
			participant: 'council',
			entryId: gate.id,
			value: { question: 'Per-project or global handle namespace?', options: ['per-project', 'global'] },
		},
		'sdd-conductor',
	)
	await w.post(m, 'sdd-conductor', 'sdd.halt', 'Holding before deliver until the Council answers.', { parent: gate.id })
}

async function seedViewerMission(w: World): Promise<void> {
	const { store } = w
	const anchor = await w.post('epic-viewer', 'sdd-conductor', 'sdd.mission.opened', 'Mission: Cortex app shell', {
		data: { mission: 'm-cortex-shell', cr: 'github-23' },
		refs: ['gh:spikyuni/cynapse#23'],
	})
	await store.createChannel({
		handle: 'm-cortex-shell',
		type: 'sdd.mission',
		title: 'Cortex app shell',
		purpose: 'Channel tree, entry timeline, Council inbox.',
		author: 'sdd-conductor',
		anchor: anchor.id,
	})
	const m = 'm-cortex-shell'
	await w.members(m, 'sdd-conductor', [
		['sdd-conductor', 'conductor'],
		['pod-viewer', 'producer'],
		['council', 'approver'],
	])
	await w.post(m, 'sdd-conductor', 'sdd.leash', 'Leash auto-all: low blast, UI only.', {
		data: { leash: 'auto-all', by: 'derived', blast: 'low', approach: ['no-spike'] },
	})
	await w.post(m, 'sdd-conductor', 'sdd.gate', 'Spec gate: approve (provisional under auto-all).', {
		data: { gate: 'spec', verdict: 'approve', by: 'agent', cause: 'dimension', provisional: true },
	})
	await w.post(m, 'pod-viewer', 'sdd.note', 'Building against the store read API agreed on thread cortex-api.', {
		refs: ['gh:spikyuni/cynapse#23'],
	})
}

// ── SDD mission graph ─────────────────────────────────────────────────────────

async function seedMissionGraph(w: World): Promise<void> {
	const { store } = w
	await store.createChannel({
		handle: 'graph-agent-comms',
		type: 'sdd.mission-graph',
		title: 'Mission graph: agent communication layer',
		purpose: 'Nodes, dependency edges, the ready frontier, claims and retirements, replayable from the entries.',
		author: 'operator',
		conventions: ['sdd.mission-graph'],
	})
	const g = 'graph-agent-comms'
	await w.members(g, 'operator', [
		['operator', 'graph-writer'],
		['sdd-conductor', 'reader'],
		['council', 'observer'],
	])
	await w.context(g, 'operator', ['gh:spikyuni/cynapse'])

	const node = (id: string, kind: string, title: string, extra: Record<string, unknown> = {}) =>
		w.post(g, 'operator', 'sdd.graph.node', `${kind} ${id}: ${title}`, {
			data: { node: id, kind, title, status: 'open', ...extra },
		})
	const edge = (from: string, to: string, kind = 'RAW') =>
		w.post(g, 'operator', 'sdd.graph.edge', `${from} → ${to} (${kind})`, { data: { from, to, kind } })
	const frontier = (ready: string[], why: Record<string, string>) =>
		w.post(g, 'operator', 'sdd.graph.frontier', `ready: ${ready.join(', ') || 'none'}`, {
			data: { ready, whyReady: why },
		})
	const claim = (id: string, by: string) =>
		w.post(g, by, 'sdd.graph.claim', `${by} claimed ${id}`, { data: { node: id, by } })
	const retire = (id: string, outcome: string, refs: string[] = []) =>
		w.post(g, 'operator', 'sdd.graph.retire', `${id} retired: ${outcome}`, { data: { node: id, outcome }, refs })

	await node('op-store', 'operation', 'Persisted store', { capstone: 'm-load-test', releaseFloor: '0.1.0' })
	await node('m-seq-order', 'mission', 'Assign seq under the write lock', {
		channel: 'm-seq-order',
		blast: 'medium',
		touchSet: ['packages/cynapse/src/store/**'],
	})
	await node('m-channel-ids', 'mission', 'Channel identity and handles', {
		channel: 'm-channel-ids',
		blast: 'high',
		touchSet: ['packages/cynapse/src/store/**', 'packages/cynapse/src/ids.ts'],
	})
	await node('m-refs', 'mission', 'Reference shorthands', { blast: 'low', touchSet: ['packages/cynapse/src/refs.ts'] })
	await node('m-load-test', 'mission', 'Load test (capstone)', {
		blast: 'low',
		touchSet: ['packages/cynapse/src/dev/**'],
	})
	await node('m-cortex-shell', 'mission', 'Cortex app shell', {
		channel: 'm-cortex-shell',
		blast: 'low',
		touchSet: ['apps/cortex/**'],
	})
	await edge('op-store', 'm-seq-order', 'parent-child')
	await edge('op-store', 'm-channel-ids', 'parent-child')
	await edge('op-store', 'm-refs', 'parent-child')
	await edge('op-store', 'm-load-test', 'parent-child')
	await edge('m-seq-order', 'm-channel-ids')
	await edge('m-seq-order', 'm-load-test')
	await edge('m-channel-ids', 'm-load-test')
	await edge('m-channel-ids', 'm-cortex-shell')
	await frontier(['m-seq-order', 'm-refs'], {
		'm-seq-order': 'no RAW predecessors',
		'm-refs': 'no RAW predecessors; touch-set disjoint from m-seq-order',
	})
	await claim('m-seq-order', 'pod-store')
	await claim('m-refs', 'pod-viewer')
	await retire('m-refs', 'merged', ['gh:spikyuni/cynapse#20'])
	await frontier([], { 'm-channel-ids': 'held: RAW predecessor m-seq-order not retired' })
	await retire('m-seq-order', 'merged', ['gh:spikyuni/cynapse#19'])
	await frontier(['m-channel-ids'], { 'm-channel-ids': 'RAW predecessor m-seq-order retired' })
	await claim('m-channel-ids', 'pod-store')
	await w.post(g, 'operator', 'sdd.graph.node', 'm-dm-dedup: discovered while speccing m-channel-ids', {
		data: { node: 'm-dm-dedup', kind: 'mission', title: 'DM deduplication', status: 'open', blast: 'low' },
	})
	await edge('m-channel-ids', 'm-dm-dedup', 'discovered-from')
	await w.post(
		g,
		'operator',
		'sdd.graph.tombstone',
		'Retract m-dm-dedup: covered by keyed channel ids in m-channel-ids.',
		{
			data: { node: 'm-dm-dedup', reason: 'covered by keyed channel ids' },
		},
	)
	await frontier([], { 'm-load-test': 'held: m-channel-ids claimed', 'm-cortex-shell': 'held: m-channel-ids claimed' })
}

// ── cyber-truss ───────────────────────────────────────────────────────────────

async function seedTruss(w: World): Promise<void> {
	const { store } = w
	await store.createChannel({
		handle: 'truss-pagination',
		type: 'truss.mission',
		title: 'Fix pagination rounding',
		purpose:
			'A developer fixed pagination in {code, test}; propagate the change through the artifact sets until the repo settles.',
		author: 'truss-ledger',
		conventions: ['cyber-truss.run-ledger', 'cyber-truss.arbitration'],
	})
	const m = 'truss-pagination'
	await w.members(m, 'truss-ledger', [
		['truss-ledger', 'run-ledger'],
		['wf-feature-delivery', 'workflow'],
		['wf-docs-update', 'workflow'],
		['wf-design', 'workflow'],
		['wf-release', 'workflow'],
		['council', 'approver'],
	])
	await w.context(m, 'truss-ledger', ['gh:cyberuni/cyber-truss#41', 'gh:cyberuni/cyber-truss:fix/pagination'])

	const land = await w.post(
		m,
		'truss-ledger',
		'truss.land',
		'Change landed in {code, test}: page count now rounds up.',
		{
			data: { set: '{code, test}', criteriaVersion: 1, commit: 'a1b2c3d' },
			refs: ['gh:cyberuni/cyber-truss@a1b2c3d'],
		},
	)
	await w.post(m, 'wf-feature-delivery', 'truss.distill', 'Intent: "round page count up".', {
		data: { workflow: 'feature-delivery', intent: 'round page count up', from: land.id },
		refs: [land.id],
	})
	await w.post(m, 'wf-docs-update', 'truss.abstain', 'Nothing in {user docs} span for a rounding change.', {
		data: { workflow: 'docs-update' },
	})
	await w.post(m, 'truss-ledger', 'truss.controller.answer', '{spec} is affected: it lacks the round-up rule.', {
		data: { set: '{spec}', answer: 'affected' },
	})
	await w.post(m, 'truss-ledger', 'truss.controller.answer', '{PRD} is too coarse to hold a rounding rule.', {
		data: { set: '{PRD}', answer: 'too coarse' },
	})
	const specWrite = await w.post(
		m,
		'wf-feature-delivery',
		'truss.contribution',
		'Replace "round down, plus one" with "round up" in the pagination spec.',
		{
			data: {
				set: '{spec}',
				artifacts: ['spec'],
				workflow: 'feature-delivery',
				provenance: { from: land.id, cause: 'distilled from the landed change', readSource: true },
			},
			refs: [land.id],
		},
	)
	await w.post(
		m,
		'truss-ledger',
		'truss.leash',
		'Leash stops: the write removes a rule from the standing specification.',
		{
			data: { outcome: 'stops', reason: 'removes a standing criterion' },
			parent: specWrite.id,
		},
	)
	await w.post(m, 'council', 'truss.approve', 'Approved: the old rule was the bug.', { parent: specWrite.id })
	const design = await w.post(
		m,
		'wf-design',
		'truss.contribution',
		'Mockup criterion: hide the page indicator when there is only one page.',
		{
			data: {
				set: '{code, test}',
				artifacts: ['mockups'],
				workflow: 'design',
				provenance: { from: specWrite.id, cause: 'routed job from the spec write', readSource: false },
			},
			refs: [specWrite.id],
		},
	)
	const spec = await w.post(
		m,
		'wf-feature-delivery',
		'truss.contribution',
		'Spec criterion: the indicator always shows the total page count.',
		{
			data: {
				set: '{code, test}',
				artifacts: ['spec'],
				workflow: 'feature-delivery',
				provenance: { from: specWrite.id, cause: 'join at {code, test}', readSource: true },
			},
			refs: [specWrite.id],
		},
	)

	// Arbitration 1: the join has no state that meets both criteria; the electorate agrees.
	const arb1Anchor = await w.post(
		m,
		'truss-ledger',
		'truss.arbitration-needed',
		'Conflict at {code, test}: "hide the indicator on one page" and "indicator always shows total" cannot both hold. Replay only moves the strain.',
		{
			data: { set: '{code, test}', criteriaVersion: 1, contributions: [design.id, spec.id] },
			refs: [design.id, spec.id],
			tags: ['truss.conflict'],
		},
	)
	await store.createChannel({
		handle: 'truss-pagination-arb-1',
		type: 'truss.arbitration',
		title: 'Indicator on a single page',
		purpose: 'Reach consensus on the page-indicator conflict at {code, test}.',
		author: 'truss-ledger',
		anchor: arb1Anchor.id,
		traits: { membership: 'fixed', wake: true },
		conventions: ['cyber-truss.arbitration'],
	})
	const a1 = 'truss-pagination-arb-1'
	await w.members(a1, 'truss-ledger', [
		['wf-design', 'proposer'],
		['wf-feature-delivery', 'proposer'],
		['wf-docs-update', 'elector'],
		['wf-release', 'elector'],
		['truss-ledger', 'clerk'],
	])
	await store.setState(
		a1,
		{
			key: 'answers',
			type: 'pending-answers',
			status: 'open',
			value: { waiting: ['wf-design', 'wf-feature-delivery', 'wf-docs-update', 'wf-release'] },
		},
		'truss-ledger',
	)
	const proposal = await w.post(
		a1,
		'wf-design',
		'truss.proposal',
		'Proposal: the indicator shows the total page count, and hides only when the total is 1.',
		{ data: { criterion: 'indicator shows total; hidden when total = 1' } },
	)
	await w.post(
		a1,
		'wf-feature-delivery',
		'truss.answer.agree',
		'Agree: this refines the spec criterion without reversing it.',
		{
			parent: proposal.id,
		},
	)
	await store.setState(
		a1,
		{ key: 'answers', type: 'pending-answers', status: 'open', value: { waiting: ['wf-docs-update', 'wf-release'] } },
		'truss-ledger',
	)
	await w.post(a1, 'wf-docs-update', 'truss.answer.yield', 'Uncontested: no {user docs} criterion either way.', {
		parent: proposal.id,
	})
	await w.post(a1, 'wf-release', 'truss.answer.agree', 'Agree; the changelog notes it as a fix.', {
		parent: proposal.id,
	})
	await store.setState(
		a1,
		{ key: 'answers', type: 'pending-answers', status: 'resolved', value: { waiting: [] } },
		'truss-ledger',
	)
	const consensus = await w.post(
		a1,
		'truss-ledger',
		'truss.consensus',
		'Consensus: 3 agree/propose, 1 yield. Criteria version 2.',
		{
			data: { agree: 3, yield: 1, disagree: 0, criteriaVersion: 2 },
		},
	)
	await store.setLifecycle(a1, 'closed', 'truss-ledger')
	const decision1 = await w.post(
		m,
		'truss-ledger',
		'truss.decision',
		'Decided (criteria v2): the indicator shows the total page count and hides when the total is 1.',
		{
			parent: arb1Anchor.id,
			refs: [consensus.id],
			data: { arbitration: a1, criteriaVersion: 2 },
			tags: ['truss.criteria-v2'],
		},
	)
	await w.post(m, 'council', 'truss.ratify', 'Ratified.', { parent: decision1.id })
	await store.pin(decision1.id, 'truss-ledger')

	// Arbitration 2: the release workflow requests a recess, the electorate splits, and it
	// escalates to the Council, where it is still waiting.
	const release = await w.post(m, 'wf-release', 'truss.contribution', 'Output {published package}: ship as a patch.', {
		data: {
			set: '{published package}',
			artifacts: ['changelog', 'published package'],
			workflow: 'release',
			provenance: { from: decision1.id, cause: 'routed from the settled {code, test}', readSource: true },
		},
		refs: [decision1.id],
	})
	const arb2Anchor = await w.post(
		m,
		'truss-ledger',
		'truss.arbitration-needed',
		'Release as patch or minor? Hiding the indicator is visible behavior; feature delivery reads it as a feature.',
		{
			data: { set: '{published package}', criteriaVersion: 2, contributions: [release.id] },
			refs: [release.id],
			tags: ['truss.conflict'],
		},
	)
	await store.createChannel({
		handle: 'truss-pagination-arb-2',
		type: 'truss.arbitration',
		title: 'Patch or minor',
		purpose: 'Decide the release level for the pagination fix.',
		author: 'truss-ledger',
		anchor: arb2Anchor.id,
		traits: { membership: 'fixed', wake: true },
		conventions: ['cyber-truss.arbitration'],
	})
	const a2 = 'truss-pagination-arb-2'
	await w.members(a2, 'truss-ledger', [
		['wf-release', 'proposer'],
		['wf-feature-delivery', 'elector'],
		['wf-design', 'elector'],
		['wf-docs-update', 'elector'],
		['truss-ledger', 'clerk'],
		['council', 'arbiter'],
	])
	await store.setState(
		a2,
		{
			key: 'answers',
			type: 'pending-answers',
			status: 'open',
			value: { waiting: ['wf-feature-delivery', 'wf-design', 'wf-docs-update'] },
		},
		'truss-ledger',
	)
	const p2 = await w.post(a2, 'wf-release', 'truss.proposal', 'Proposal: patch. The rounding was a bug.', {
		data: { level: 'patch' },
	})
	await w.post(
		a2,
		'wf-feature-delivery',
		'truss.answer.disagree',
		'Disagree: hiding the indicator is new behavior. Minor.',
		{
			parent: p2.id,
			data: { counter: 'minor' },
		},
	)
	await w.post(
		a2,
		'wf-design',
		'truss.answer.request-recess',
		'Request recess: the design system team decides what counts as visible behavior.',
		{
			parent: p2.id,
		},
	)
	await w.post(a2, 'wf-docs-update', 'truss.answer.yield', 'Uncontested / yield.', { parent: p2.id })
	await store.setState(
		a2,
		{ key: 'answers', type: 'pending-answers', status: 'resolved', value: { waiting: [], split: true } },
		'truss-ledger',
	)
	const escalation = await w.post(
		a2,
		'truss-ledger',
		'truss.escalation',
		'No consensus (1 patch, 1 minor, 1 recess, 1 yield). An agent may not decide a release level against a disagreement: escalating to the Council.',
		{ data: { tally: { patch: 1, minor: 1, recess: 1, yield: 1 } }, tags: ['council.attention'] },
	)
	await store.setState(
		a2,
		{
			key: 'escalation',
			type: 'needs-input',
			status: 'open',
			participant: 'council',
			entryId: escalation.id,
			value: { question: 'Release the pagination fix as a patch or a minor?', options: ['patch', 'minor'] },
		},
		'truss-ledger',
	)
	await store.setLifecycle(a2, 'escalated', 'truss-ledger')
	await store.markRead(m, 'council', decision1.id)
}

// ── coordination, change feed, DM ─────────────────────────────────────────────

async function seedCoordination(w: World): Promise<void> {
	const { store } = w
	await store.createChannel({
		handle: 'coord-cynapse',
		type: 'coord.channel',
		title: 'cynapse agents',
		purpose: 'Who is working on what in spikyuni/cynapse; claims, leases and handoffs.',
		author: 'operator',
		traits: { membership: 'open', wake: false },
	})
	const c = 'coord-cynapse'
	await w.members(c, 'operator', [
		['operator', 'dispatcher'],
		['pod-store', 'member'],
		['pod-viewer', 'member'],
		['sdd-conductor', 'member'],
		['council', 'observer'],
	])
	await w.post(
		c,
		'operator',
		'coord.dispatch',
		'pod-store takes m-channel-ids; pod-viewer takes m-cortex-shell. Store merges first.',
		{
			refs: ['m-channel-ids', 'm-cortex-shell'],
		},
	)
	const lease = await w.post(
		c,
		'pod-store',
		'coord.lease',
		'Leasing packages/cynapse/src/store/** for m-channel-ids.',
		{
			data: { paths: ['packages/cynapse/src/store/**'], exclusive: true, ttlMinutes: 240 },
		},
	)
	await store.setState(
		c,
		{
			key: 'lease:packages/cynapse/src/store/**',
			type: 'lease',
			status: 'open',
			participant: 'pod-store',
			entryId: lease.id,
			value: { paths: ['packages/cynapse/src/store/**'], exclusive: true, ttlMinutes: 240 },
		},
		'pod-store',
	)
	const question = await w.post(
		c,
		'pod-viewer',
		'coord.question',
		'Is Store sync or async? I would rather not wrap twice.',
	)
	await w.post(c, 'pod-store', 'coord.answer', 'Async: the store talks to DNA.', {
		parent: question.id,
	})
	await w.post(c, 'pod-viewer', 'coord.ack', 'Thanks, coding against async.', { parent: question.id })
	await store.markRead(c, 'council')
	await w.post(
		c,
		'pod-store',
		'coord.handoff',
		'Store API pushed; the viewer can switch from its fixture to the real import.',
		{
			refs: ['gh:spikyuni/cynapse:feat/prototype-core'],
		},
	)
}

async function seedFeed(w: World): Promise<void> {
	const { store } = w
	await store.createChannel({
		handle: 'feed-cynapse',
		type: 'feed.changes',
		title: 'spikyuni/cynapse changes',
		purpose: 'Trunk moves, CI results and releases, for agents to react to.',
		author: 'git-watch',
		traits: { membership: 'open', wake: true, retention: '30d' },
	})
	const f = 'feed-cynapse'
	await w.members(f, 'git-watch', [
		['git-watch', 'publisher'],
		['ci', 'publisher'],
		['operator', 'subscriber'],
		['pod-store', 'subscriber'],
		['council', 'subscriber'],
	])
	await w.post(f, 'git-watch', 'feed.main.moved', 'main moved to 0c173b2: docs(research) (#14)', {
		refs: ['gh:spikyuni/cynapse@0c173b2', 'gh:spikyuni/cynapse#14'],
		data: { from: 'eb01016', to: '0c173b2' },
	})
	await w.post(f, 'ci', 'feed.ci.failed', 'CI failed on feat/seq-order: knip found an unused export.', {
		refs: ['gh:spikyuni/cynapse#19'],
		data: { branch: 'feat/seq-order', job: 'verify' },
		tags: ['ci.lint'],
	})
	await w.post(f, 'ci', 'feed.ci.passed', 'CI green on feat/seq-order.', {
		refs: ['gh:spikyuni/cynapse#19'],
		data: { branch: 'feat/seq-order' },
	})
	await store.markRead(f, 'council')
	await w.post(
		f,
		'git-watch',
		'feed.main.moved',
		'main moved to 5d4e3f2: feat: assign seq under the write lock (#19)',
		{
			refs: ['gh:spikyuni/cynapse@5d4e3f2', 'gh:spikyuni/cynapse#19'],
			data: { from: '0c173b2', to: '5d4e3f2' },
		},
	)
	await w.post(f, 'ci', 'feed.ci.failed', 'CI failed on main: flaky load test timeout on the macOS runner.', {
		refs: ['gh:spikyuni/cynapse@5d4e3f2'],
		data: { branch: 'main', job: 'test' },
		tags: ['ci.flaky', 'council.attention'],
	})
}

async function seedDm(w: World): Promise<void> {
	const { store } = w
	await store.createChannel({
		handle: 'dm-council-conductor',
		type: 'cynapse.dm',
		title: 'Council ↔ SDD conductor',
		author: 'sdd-conductor',
		key: 'dm:council,sdd-conductor',
		traits: { membership: 'fixed', wake: true },
	})
	const d = 'dm-council-conductor'
	await w.members(d, 'sdd-conductor', [
		['council', 'participant'],
		['sdd-conductor', 'participant'],
	])
	const pending = await store.states({ type: 'needs-input', status: 'open', participant: 'council' })
	const waiting = pending.flatMap((state) => state.entryId ?? [])
	await w.post(
		d,
		'sdd-conductor',
		'cynapse.message',
		`${waiting.length} decisions are waiting on you: ${waiting.join(', ')}.`,
		{
			refs: waiting,
			tags: ['council.attention'],
		},
	)
}
