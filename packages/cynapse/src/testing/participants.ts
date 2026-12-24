import type { Store } from '../store/types.js'

/**
 * Registers an agent of each name, under one test registrar, and returns their ids. Nobody is
 * created by being named, so a test registers everyone it names first.
 */
export async function enroll<const Name extends string>(store: Store, ...names: Name[]): Promise<Record<Name, string>> {
	const registrar = await store.registerParticipant({ key: 'test:registrar', kind: 'service', name: 'registrar' })
	const ids = {} as Record<Name, string>
	for (const name of names) {
		const { participant } = await store.registerParticipant({
			key: `test:${name}`,
			kind: 'agent',
			name,
			registeredBy: registrar.participant.id,
		})
		ids[name] = participant.id
	}
	return ids
}
