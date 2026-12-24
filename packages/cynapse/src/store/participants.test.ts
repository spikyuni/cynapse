import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CynapseError, EXIT_AMBIGUOUS_ADDRESS, EXIT_UNKNOWN_ADDRESS } from '../cli-error.js'
import { removeTemp, tempDir } from '../testing/temp.js'
import { openStore } from './open.js'
import type { Participant, Store } from './types.js'

let dir: string
let store: Store
let legion: Participant

beforeEach(async () => {
	dir = tempDir('cynapse-participants-')
	store = openStore({ path: join(dir, 'a.dna') })
	legion = (
		await store.registerParticipant({
			key: 'cyberlegion:unit/37757199c374e73a',
			kind: 'service',
			name: 'cyberlegion',
		})
	).participant
})

afterEach(async () => {
	await store.close()
	removeTemp(dir)
})

async function captureError(promise: Promise<unknown>): Promise<CynapseError> {
	try {
		await promise
	} catch (error) {
		if (error instanceof CynapseError) return error
		throw error
	}
	throw new Error('expected a CynapseError')
}

function register(key: string, name: string, kind: Participant['kind'] = 'agent') {
	return store.registerParticipant({ key, kind, name, registeredBy: legion.id })
}

const members = async (ref: string) =>
	(await store.getChannel(ref))?.members.map(({ participant, role }) => ({ participant, role }))

describe('registerParticipant', () => {
	it('mints an id and creates an address channel owned by the participant', async () => {
		const { participant, channel } = await register('cyberlegion:role/reviewer', 'reviewer')

		expect(participant).toEqual({
			id: expect.stringMatching(/^[0-9a-z]{8}\/\d+$/),
			kind: 'agent',
			name: 'reviewer',
			status: 'active',
			key: 'cyberlegion:role/reviewer',
			registeredBy: legion.id,
		})
		expect(channel).toMatchObject({
			handle: 'reviewer',
			kind: 'address',
			owner: participant.id,
			subjects: [{ store: 'cynapse', nativeId: participant.id }],
		})
		expect((await store.getChannelBySubject({ store: 'cynapse', nativeId: participant.id }))?.id).toBe(channel.id)
	})

	it('writes no entry in the address channel', async () => {
		const { channel } = await register('cyberlegion:role/reviewer', 'reviewer')
		expect(await store.entries(channel.id)).toEqual([])
	})

	it('makes the participant a member of its address channel, so a direct message shows in its unread', async () => {
		const { participant: reviewer, channel } = await register('cyberlegion:role/reviewer', 'reviewer')
		const { participant: builder } = await register('cyberlegion:role/builder', 'builder')
		expect(await members(channel.id)).toEqual([{ participant: reviewer.id, role: 'owner' }])

		expect(await store.unread(reviewer.id)).toEqual([])
		await store.append(channel.id, { author: builder.id, type: 'demo.ask', body: 'Can you review the fix today?' })
		expect(await store.unread(reviewer.id)).toEqual([{ channelId: channel.id, handle: 'reviewer', count: 1 }])
	})

	it('lets a unit register itself as a service, with no registrant given', async () => {
		expect(legion).toMatchObject({ kind: 'service', registeredBy: legion.id })
		expect(await store.getChannelBySubject({ store: 'cynapse', nativeId: legion.id })).toMatchObject({
			owner: legion.id,
		})
	})

	it('refuses a self-registration that is not a service', async () => {
		const error = await captureError(store.registerParticipant({ key: 'cyberlegion:role/x', kind: 'agent', name: 'x' }))
		expect(error.message).toContain('service')
	})

	it('refuses a registrant that is not a registered service', async () => {
		const { participant: human } = await register('cyberlegion:human/unional', 'unional', 'human')
		const by = (registeredBy: string) =>
			store.registerParticipant({ key: 'cyberlegion:role/b', kind: 'agent', name: 'b', registeredBy })
		expect((await captureError(by(human.id))).message).toContain('service')
		expect((await captureError(by('nobody'))).code).toBe('not_found')
	})

	it('requires the key to be namespaced by the registering unit', async () => {
		expect((await captureError(register('reviewer', 'reviewer'))).message).toContain('namespaced')
		expect((await captureError(register('cyberlegion:', 'reviewer'))).message).toContain('namespaced')
	})

	it('is a no-op when the same key registers again, writing nothing', async () => {
		const first = await register('cyberlegion:role/reviewer', 'reviewer')
		const { token } = await store.changes()
		const again = await register('cyberlegion:role/reviewer', 'reviewer')

		expect(again).toEqual(first)
		expect((await store.changes(token)).channels).toEqual([])
		expect(await store.participants({ registeredBy: legion.id })).toHaveLength(2)
	})

	it('makes one participant when the same key registers several times at once', async () => {
		const all = await Promise.all([1, 2, 3, 4].map(() => register('cyberlegion:role/reviewer', 'reviewer')))
		expect(new Set(all.map((r) => r.participant.id)).size).toBe(1)
		expect(new Set(all.map((r) => r.channel.id)).size).toBe(1)
	})

	it('fails with id_conflict when the same key registers with a different kind', async () => {
		await register('cyberlegion:role/reviewer', 'reviewer')
		const error = await captureError(register('cyberlegion:role/reviewer', 'reviewer', 'human'))
		expect(error.code).toBe('id_conflict')
		expect(error.message).toContain('kind')
	})

	it('gives a second participant with a taken name a handle of its own', async () => {
		const first = await register('cyberlegion:role/reviewer', 'reviewer')
		const second = await register('other:role/reviewer', 'reviewer')

		expect(first.channel.handle).toBe('reviewer')
		expect(second.channel.handle).toBe(`reviewer-${second.participant.id.split('/')[1]}`)
	})

	it('derives a valid handle from a name that is not one', async () => {
		const { channel } = await register('cyberlegion:human/ada', 'Ada Lovelace', 'human')
		expect(channel.handle).toBe('Ada-Lovelace')
	})

	it('makes a handle from a name with long runs of dashes in linear time', async () => {
		const dashes = '-'.repeat(50_000)
		const started = performance.now()
		const inner = (await register('cyberlegion:role/inner', `x${dashes}y`)).channel
		const edges = (await register('cyberlegion:role/edges', `${dashes}z${dashes}`)).channel
		expect(performance.now() - started).toBeLessThan(1_000)
		expect(inner.handle).toBe(`x${dashes}y`)
		expect(edges.handle).toBe('z')
	})

	it('moves the change token, naming the new address channel', async () => {
		const { token } = await store.changes()
		const { channel } = await register('cyberlegion:role/reviewer', 'reviewer')
		expect((await store.changes(token)).channels.map((c) => c.channelId)).toEqual([channel.id])
	})
})

describe('retireParticipant', () => {
	it('marks the participant retired, keeping the channel readable', async () => {
		const { participant, channel } = await register('cyberlegion:role/reviewer', 'reviewer')

		const retired = await store.retireParticipant(participant.id, legion.id)

		expect(retired.status).toBe('retired')
		expect((await store.participants({ status: 'retired' })).map((p) => p.id)).toEqual([participant.id])
		expect((await store.getChannel(channel.id))?.handle).toBe('reviewer')
		expect(await store.entries(channel.id)).toEqual([])
	})

	it('is a no-op on a participant already retired', async () => {
		const { participant } = await register('cyberlegion:role/reviewer', 'reviewer')
		const first = await store.retireParticipant(participant.id, legion.id)
		expect(await store.retireParticipant(participant.id, legion.id)).toEqual(first)
	})

	it('fails for an unknown participant', async () => {
		expect((await captureError(store.retireParticipant('nobody', legion.id))).code).toBe('not_found')
	})

	it('is revived by registering the key again, in the same address channel', async () => {
		const { participant, channel } = await register('cyberlegion:role/reviewer', 'reviewer')
		await store.retireParticipant(participant.id, legion.id)

		const revived = await register('cyberlegion:role/reviewer', 'reviewer')

		expect(revived.participant).toMatchObject({ id: participant.id, status: 'active' })
		expect(revived.channel.id).toBe(channel.id)
		expect((await store.resolveAddress('reviewer')).participant.id).toBe(participant.id)
	})
})

describe('renameParticipant', () => {
	it('renames the participant and its address handle, keeping the old handle as an alias', async () => {
		const { participant, channel } = await register('cyberlegion:role/reviewer', 'reviewer')

		const renamed = await store.renameParticipant(participant.id, 'critic', legion.id)

		expect(renamed.name).toBe('critic')
		expect(await store.getChannel(channel.id)).toMatchObject({ handle: 'critic', aliases: ['reviewer'] })
	})

	it('resolves the old handle as an alias, and the new name', async () => {
		const { participant } = await register('cyberlegion:role/reviewer', 'reviewer')
		await store.renameParticipant(participant.id, 'critic', legion.id)

		expect((await store.resolveAddress('critic')).participant.id).toBe(participant.id)
		expect((await store.resolveAddress('reviewer')).participant.id).toBe(participant.id)
	})

	it('writes nothing when the name is unchanged', async () => {
		const { participant } = await register('cyberlegion:role/reviewer', 'reviewer')
		const { token } = await store.changes()
		await store.renameParticipant(participant.id, 'reviewer', legion.id)
		expect(await store.changes(token)).toEqual({ token, channels: [] })
	})
})

describe('resolveAddress', () => {
	it('returns the one active participant with that name, with its address channel', async () => {
		const { participant, channel } = await register('cyberlegion:role/reviewer', 'reviewer')
		expect(await store.resolveAddress('reviewer')).toEqual({
			participant,
			channel: await store.getChannel(channel.id),
		})
	})

	it('matches exactly, never by prefix or case', async () => {
		await register('cyberlegion:role/reviewer', 'reviewer')
		expect((await captureError(store.resolveAddress('review'))).code).toBe('unknown_address')
		expect((await captureError(store.resolveAddress('Reviewer'))).code).toBe('unknown_address')
	})

	it('fails with unknown_address and its own exit code when nothing matches', async () => {
		const error = await captureError(store.resolveAddress('reviewer'))
		expect(error).toMatchObject({ code: 'unknown_address', exitCode: EXIT_UNKNOWN_ADDRESS })
	})

	it('fails with ambiguous_address listing every candidate, and never picks one', async () => {
		const first = (await register('cyberlegion:role/reviewer', 'reviewer')).participant
		const second = (await register('other:role/reviewer', 'reviewer', 'human')).participant

		const error = await captureError(store.resolveAddress('reviewer'))

		expect(error).toMatchObject({ code: 'ambiguous_address', exitCode: EXIT_AMBIGUOUS_ADDRESS })
		const candidates = [first, second]
			.map(({ id, kind, name, registeredBy }) => ({ id, kind, name, registeredBy }))
			.sort((a, b) => (a.id < b.id ? -1 : 1))
		expect(error.details).toEqual({ candidates })
		for (const candidate of candidates) expect(error.message).toContain(candidate.id)
	})

	it('ignores retired participants', async () => {
		const first = (await register('cyberlegion:role/reviewer', 'reviewer')).participant
		const second = (await register('other:role/reviewer', 'reviewer')).participant
		await store.retireParticipant(first.id, legion.id)

		expect((await store.resolveAddress('reviewer')).participant.id).toBe(second.id)
		await store.retireParticipant(second.id, legion.id)
		expect((await captureError(store.resolveAddress('reviewer'))).code).toBe('unknown_address')
	})

	it('narrows by kind', async () => {
		await register('cyberlegion:role/reviewer', 'reviewer')
		const human = (await register('cyberlegion:human/reviewer', 'reviewer', 'human')).participant

		expect((await store.resolveAddress('reviewer', { kinds: ['human'] })).participant.id).toBe(human.id)
		expect((await captureError(store.resolveAddress('reviewer', { kinds: ['service'] }))).code).toBe('unknown_address')
	})

	it('matches a handle that differs from the name', async () => {
		await register('cyberlegion:role/reviewer', 'reviewer')
		const second = await register('other:role/reviewer', 'reviewer')

		expect((await store.resolveAddress(second.channel.handle)).participant.id).toBe(second.participant.id)
	})

	it('resolves a pre-registry participant by name, with no address channel', async () => {
		await store.addParticipant({ id: 'alice', kind: 'human', name: 'Alice' })
		expect(await store.resolveAddress('Alice')).toEqual({
			participant: { id: 'alice', kind: 'human', name: 'Alice', status: 'active' },
		})
	})

	it('does not count a participant twice when its name and handle both match', async () => {
		const { participant } = await register('cyberlegion:role/reviewer', 'reviewer')
		expect((await store.resolveAddress('reviewer')).participant.id).toBe(participant.id)
	})
})

describe('addParticipant', () => {
	it('inserts, then updates by id, and keeps one participant', async () => {
		await store.addParticipant({ id: 'alice', kind: 'agent', name: 'alice' })
		const updated = await store.addParticipant({ id: 'alice', kind: 'human', name: 'Alice' })
		expect(await store.addParticipant({ id: 'alice', kind: 'human', name: 'Alice' })).toEqual(updated)

		expect((await store.participants()).filter((p) => p.id === 'alice')).toEqual([
			{ id: 'alice', kind: 'human', name: 'Alice', status: 'active' },
		])
	})
})

describe('participants', () => {
	it('lists by status and by registering unit, for reconciliation', async () => {
		const other = (await store.registerParticipant({ key: 'hive:unit/1', kind: 'service', name: 'hive' })).participant
		const reviewer = (await register('cyberlegion:role/reviewer', 'reviewer')).participant
		const drone = (
			await store.registerParticipant({ key: 'hive:drone/1', kind: 'agent', name: 'drone', registeredBy: other.id })
		).participant
		await store.retireParticipant(drone.id, other.id)

		const ids = async (query: Parameters<Store['participants']>[0]) =>
			(await store.participants(query)).map((p) => p.id)
		expect(await ids({ registeredBy: legion.id })).toEqual([legion.id, reviewer.id].sort())
		expect(await ids({ registeredBy: other.id, status: 'active' })).toEqual([other.id])
		expect(await ids({ status: 'retired' })).toEqual([drone.id])
	})
})
