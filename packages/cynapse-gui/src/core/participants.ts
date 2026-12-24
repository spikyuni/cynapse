// Who is who: the store deals in ids, and the Council is known by name.
import { ActionError } from './actions.ts'
import { COUNCIL, type Participant, type Store } from './model.ts'

/** The participant of this exact id, else the one active participant of this name. */
export function findParticipant(participants: Participant[], given: string): Participant | undefined {
	const exact = participants.find((p) => p.id === given)
	if (exact) return exact
	const named = participants.filter((p) => p.status === 'active' && p.name === given)
	if (named.length > 1) {
		const ids = named.map((p) => p.id).join(', ')
		throw new ActionError(`"${given}" names ${named.length} active participants: ${ids}`)
	}
	return named[0]
}

/** The Council's id. Nobody is created by being named, so it has to have been registered. */
export async function councilId(store: Store, name: string = COUNCIL): Promise<string> {
	const found = findParticipant(await store.participants(), name)
	if (!found) {
		throw new ActionError(`no participant is named "${name}"; register it with \`cynapse participant register\``)
	}
	return found.id
}

/**
 * What the UI calls a participant: its name, with its id where two active participants share
 * it. Anything that is not a participant's id, such as a channel handle, is left as it is.
 */
export function participantNames(participants: Participant[]): (id: string) => string {
	return (id) => {
		const found = participants.find((p) => p.id === id)
		if (!found) return id
		const namesakes = participants.filter((p) => p.status === 'active' && p.name === found.name)
		return namesakes.length > 1 ? `${found.name} (${id})` : found.name
	}
}
