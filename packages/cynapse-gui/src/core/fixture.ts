// Demo data shaped like cynapse-core's `cynapse dev seed`: an SDD initiative → epic →
// mission hierarchy, an SDD mission graph, a cyber-truss mission whose arbitration
// escalates to the Council, a coordination channel, and a change feed.
import { createMemoryStore, id, type MemoryStore } from './memory-store.ts'

export async function createFixtureStore(): Promise<MemoryStore> {
	const store = createMemoryStore({ now: () => new Date('2026-09-28T09:00:00Z') })
	for (const [name, kind] of [
		['council', 'human'],
		['planner', 'agent'],
		['builder', 'agent'],
		['reviewer', 'agent'],
		['spec-writer', 'agent'],
		['test-writer', 'agent'],
		['impl-writer', 'agent'],
		['operator', 'agent'],
		['github', 'service'],
	] as const) {
		await store.registerParticipant({ key: `fixture:${name}`, kind, name })
	}
	const change = await seedCoordination(store)
	const decision = await seedHierarchy(store, change)
	await seedGraph(store)
	await seedTruss(store, decision)
	return store
}

async function seedHierarchy(store: MemoryStore, change: string) {
	await store.createChannel({
		handle: 'init-identity',
		type: 'sdd.initiative',
		title: 'Identity platform',
		purpose: 'Replace session cookies with token-based identity across the fleet.',
		members: [
			{ participant: id('council'), role: 'owner' },
			{ participant: id('planner'), role: 'planner' },
		],
		refs: ['gh:spikyuni/cynapse#20'],
	})
	await store.append('init-identity', {
		author: id('council'),
		type: 'sdd.initiative.opened',
		body: 'Open the identity platform initiative.',
	})
	const epics = [
		{ handle: 'epic-auth', title: 'Authentication', missions: ['m-login', 'm-token-refresh'] },
		{ handle: 'epic-audit', title: 'Audit trail', missions: ['m-audit-log'] },
	]
	const missionTitles: Record<string, string> = {
		'm-login': 'Login with tokens',
		'm-token-refresh': 'Token refresh',
		'm-audit-log': 'Audit log writer',
	}
	for (const epic of epics) {
		const anchor = await store.append('init-identity', {
			author: id('planner'),
			type: 'sdd.epic.opened',
			body: `Epic: ${epic.title}`,
		})
		await store.createChannel({
			handle: epic.handle,
			type: 'sdd.epic',
			title: epic.title,
			anchor: anchor.id,
			members: [
				{ participant: id('council'), role: 'owner' },
				{ participant: id('planner'), role: 'planner' },
			],
		})
		for (const mission of epic.missions) {
			const opened = await store.append(epic.handle, {
				author: id('planner'),
				type: 'sdd.mission.opened',
				body: `Mission: ${missionTitles[mission]}`,
			})
			await store.createChannel({
				handle: mission,
				type: 'sdd.mission',
				title: missionTitles[mission] ?? mission,
				anchor: opened.id,
				members: [
					{ participant: id('council'), role: 'owner' },
					{ participant: id('builder'), role: 'builder' },
					{ participant: id('reviewer'), role: 'reviewer' },
				],
				refs: [`gh:spikyuni/cynapse#${30 + epic.missions.indexOf(mission)}`],
				conventions: ['sdd.mission-ledger'],
			})
			await store.defineView(mission, {
				name: 'distilled',
				filter: { types: ['sdd.decision', 'sdd.outcome', 'cynapse.summary'] },
			})
		}
	}

	// A reconciled mission: a raw ledger with a distilled view over it.
	await store.append('m-login', {
		author: id('builder'),
		type: 'sdd.note',
		body: 'Explored the session middleware; three call sites read the cookie directly.',
		tags: ['topic:auth'],
		refs: ['gh:spikyuni/cynapse#31'],
	})
	await store.append('m-login', {
		author: id('builder'),
		type: 'sdd.note',
		body: 'Tried a shim in front of the cookie reader — too leaky, dropping it.',
		tags: ['topic:auth'],
	})
	const decision = await store.append('m-login', {
		author: id('builder'),
		type: 'sdd.decision',
		body: 'Issue short-lived access tokens (15 min) and rotate refresh tokens on use.',
		tags: ['topic:auth', 'decision:tokens'],
	})
	const review = await store.append('m-login', {
		author: id('reviewer'),
		type: 'sdd.review',
		body: 'Agree. Make the rotation window configurable.',
		parent: decision.id,
	})
	await store.append('m-login', {
		author: id('builder'),
		type: 'sdd.note',
		body: 'Done — window is `AUTH_ROTATION_MS`.',
		parent: review.id,
	})
	await store.append('m-login', {
		author: id('builder'),
		type: 'sdd.outcome',
		body: 'Login issues tokens. Merged in gh:spikyuni/cynapse#34.',
		refs: ['gh:spikyuni/cynapse#34'],
		tags: ['topic:auth'],
	})
	await store.pin(decision.id)
	await store.setLifecycle('m-login', 'reconciled')
	await store.markRead('m-login', id('council'), decision.id)

	// A mission that needs the Council.
	await store.append('m-token-refresh', {
		author: id('builder'),
		type: 'sdd.note',
		body: 'Refresh endpoint drafted. Open question on revocation.',
		tags: ['topic:auth'],
	})
	const ask = await store.append('m-token-refresh', {
		author: id('builder'),
		type: 'sdd.needs-input',
		body: 'Should a revoked refresh token revoke the whole family, or only itself?',
		tags: ['topic:auth'],
	})
	await store.setState(
		'm-token-refresh',
		{ key: 'revocation', type: 'needs-input', status: 'open', participant: id('council'), entryId: ask.id },
		id('builder'),
	)

	await store.append('m-audit-log', {
		author: id('builder'),
		type: 'sdd.note',
		body: 'Audit writer appends to the change feed; retention 90 days.',
		tags: ['topic:audit'],
		refs: [change],
	})
	return decision.id
}

async function seedGraph(store: MemoryStore) {
	await store.createChannel({
		handle: 'graph-identity',
		type: 'sdd.mission-graph',
		title: 'Identity mission graph',
		members: [
			{ participant: id('council'), role: 'owner' },
			{ participant: id('operator'), role: 'dispatcher' },
		],
	})
	const node = (name: string, title: string, channel?: string) =>
		store.append('graph-identity', {
			author: id('planner'),
			type: 'sdd.graph.node',
			body: title,
			data: { node: name, kind: 'mission', title, status: 'open', channel },
		})
	const edge = (from: string, to: string) =>
		store.append('graph-identity', {
			author: id('planner'),
			type: 'sdd.graph.edge',
			body: `${from} → ${to}`,
			data: { from, to, kind: 'RAW' },
		})
	const frontier = (ready: string[], whyReady: Record<string, string>) =>
		store.append('graph-identity', {
			author: id('operator'),
			type: 'sdd.graph.frontier',
			body: `ready: ${ready.join(', ') || '(none)'}`,
			data: { ready, whyReady },
		})
	await node('login', 'Login with tokens', 'm-login')
	await node('refresh', 'Token refresh', 'm-token-refresh')
	await node('audit', 'Audit log writer', 'm-audit-log')
	await node('revocation', 'Revocation list')
	await node('sso', 'Single sign-on')
	await edge('login', 'refresh')
	await edge('login', 'audit')
	await edge('refresh', 'revocation')
	await edge('audit', 'sso')
	await edge('revocation', 'sso')
	await frontier(['login'], { login: 'no RAW predecessors' })
	await store.append('graph-identity', {
		author: id('operator'),
		type: 'sdd.graph.claim',
		body: 'builder claims login',
		data: { node: 'login', by: 'builder' },
	})
	await store.append('graph-identity', {
		author: id('operator'),
		type: 'sdd.graph.retire',
		body: 'login retired: merged',
		data: { node: 'login', outcome: 'merged' },
	})
	await frontier(['refresh', 'audit'], {
		refresh: 'RAW predecessor login retired',
		audit: 'RAW predecessor login retired',
		revocation: 'held: RAW predecessor refresh not retired',
	})
	await store.append('graph-identity', {
		author: id('operator'),
		type: 'sdd.graph.claim',
		body: 'builder claims refresh',
		data: { node: 'refresh', by: 'builder' },
	})
}

async function seedTruss(store: MemoryStore, decided: string) {
	const electorate = [id('spec-writer'), id('test-writer'), id('impl-writer')]
	await store.createChannel({
		handle: 'truss-auth',
		type: 'truss.mission',
		title: 'Propagate token auth across artifacts',
		purpose: 'Carry the token-auth change through spec, tests, and implementation.',
		members: [
			{ participant: id('council'), role: 'owner' },
			...electorate.map((p) => ({ participant: p, role: 'workflow' })),
		],
		refs: ['gh:spikyuni/cynapse#40', decided],
	})
	const contribution = (author: string, artifact: string, body: string) =>
		store.append('truss-auth', {
			author,
			type: 'truss.contribution',
			body,
			tags: ['topic:auth', `artifact:${artifact}`],
			data: {
				set: artifact,
				artifacts: [`${artifact}/auth.md`],
				workflow: 'token-auth',
				provenance: { from: decided },
			},
		})
	const spec = await contribution(id('spec-writer'), 'spec', 'Spec: tokens expire after 15 minutes; refresh rotates.')
	const tests = await contribution(
		id('test-writer'),
		'tests',
		'Tests assert a 15-minute expiry and single-use refresh tokens.',
	)
	const impl = await contribution(id('impl-writer'), 'impl', 'Impl keeps a 60-minute expiry for legacy clients.')

	// A settled arbitration: anchor → child channel → decision written back.
	const settled = await store.append('truss-auth', {
		author: id('test-writer'),
		type: 'truss.arbitration-needed',
		body: 'Does refresh rotation apply to legacy clients?',
		refs: [spec.id, tests.id],
	})
	await store.createChannel({
		handle: 'arb-auth-rotation',
		type: 'truss.arbitration',
		title: 'Rotation for legacy clients',
		anchor: settled.id,
		members: electorate.map((p) => ({ participant: p, role: 'elector' })),
	})
	const agreeSpec = await store.append('arb-auth-rotation', {
		author: id('spec-writer'),
		type: 'truss.answer.agree',
		body: 'Rotation applies to every client.',
		refs: [spec.id],
	})
	const agreeTest = await store.append('arb-auth-rotation', {
		author: id('test-writer'),
		type: 'truss.answer.agree',
		body: 'Tests already assume it.',
		refs: [tests.id],
	})
	const yielded = await store.append('arb-auth-rotation', {
		author: id('impl-writer'),
		type: 'truss.answer.yield',
		body: 'Uncontested — yielding.',
	})
	await store.setState(
		'arb-auth-rotation',
		{ key: 'answers', type: 'pending-answers', status: 'resolved', value: { waiting: [] } },
		id('spec-writer'),
	)
	store.setLifecycle('arb-auth-rotation', 'closed')
	await store.append('truss-auth', {
		author: id('spec-writer'),
		type: 'truss.decision',
		body: 'Rotation applies to all clients, legacy included.',
		parent: settled.id,
		refs: [agreeSpec.id, agreeTest.id, yielded.id],
		tags: ['topic:auth'],
		data: { outcome: 'agree', arbitration: 'arb-auth-rotation' },
	})

	// An open arbitration that has escalated to the Council.
	const open = await store.append('truss-auth', {
		author: id('impl-writer'),
		type: 'truss.arbitration-needed',
		body: 'Token expiry: 15 minutes (spec, tests) or 60 minutes (impl)?',
		refs: [spec.id, tests.id, impl.id],
		tags: ['topic:auth'],
	})
	await store.createChannel({
		handle: 'arb-auth-expiry',
		type: 'truss.arbitration',
		title: 'Token expiry',
		anchor: open.id,
		members: [
			{ participant: id('council'), role: 'arbiter' },
			...electorate.map((p) => ({ participant: p, role: 'elector' })),
		],
	})
	await store.append('arb-auth-expiry', {
		author: id('spec-writer'),
		type: 'truss.answer.agree',
		body: '15 minutes — the spec is explicit.',
		refs: [spec.id],
	})
	await store.append('arb-auth-expiry', {
		author: id('impl-writer'),
		type: 'truss.answer.disagree',
		body: 'Legacy clients cannot refresh that often; 60 minutes.',
		refs: [impl.id],
	})
	await store.setState(
		'arb-auth-expiry',
		{ key: 'answers', type: 'pending-answers', status: 'open', value: { waiting: ['test-writer'] } },
		id('spec-writer'),
	)
	store.setLifecycle('arb-auth-expiry', 'escalated')
	const escalation = await store.append('arb-auth-expiry', {
		author: id('spec-writer'),
		type: 'truss.escalation',
		body: 'Deadlocked 1–1 with test-writer silent. Council: which expiry?',
		tags: ['topic:auth'],
	})
	await store.setState(
		'arb-auth-expiry',
		{
			key: 'escalation',
			type: 'needs-input',
			status: 'open',
			participant: id('council'),
			entryId: escalation.id,
			value: { question: 'Token expiry?', options: ['15 minutes', '60 minutes'] },
		},
		id('spec-writer'),
	)
}

async function seedCoordination(store: MemoryStore) {
	await store.createChannel({
		handle: 'coord',
		type: 'coord.channel',
		title: 'Fleet coordination',
		members: [
			{ participant: id('council'), role: 'observer' },
			{ participant: id('operator'), role: 'dispatcher' },
			{ participant: id('builder'), role: 'agent' },
		],
	})
	await store.append('coord', { author: id('operator'), type: 'coord.message', body: 'builder: take refresh next.' })
	await store.append('coord', {
		author: id('builder'),
		type: 'coord.lease',
		body: 'Leasing src/auth/** for 30 min.',
		data: { paths: ['src/auth/**'], ttl: 1800, exclusive: true },
	})
	await store.setState(
		'coord',
		{
			key: 'lease:src/auth',
			type: 'lease',
			status: 'open',
			participant: id('builder'),
			value: { paths: ['src/auth/**'] },
		},
		id('builder'),
	)
	await store.append('coord', {
		author: id('builder'),
		type: 'coord.message',
		body: 'Waiting on the Council for revocation semantics.',
	})

	await store.createChannel({
		handle: 'changes',
		type: 'feed.changes',
		title: 'Change feed',
		members: [{ participant: id('council'), role: 'observer' }],
	})
	const merged = await store.append('changes', {
		author: id('github'),
		type: 'feed.change',
		body: 'PR merged: token login.',
		refs: ['gh:spikyuni/cynapse#34'],
	})
	await store.append('changes', {
		author: id('github'),
		type: 'feed.change',
		body: 'Issue opened: revocation semantics.',
		refs: ['gh:spikyuni/cynapse#41'],
	})
	return merged.id
}
