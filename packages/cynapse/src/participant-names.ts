/** How participants are shown to a reader, and the errors for a name that does not pick out one. */

import { CynapseError, EXIT_AMBIGUOUS_ADDRESS, EXIT_UNKNOWN_ADDRESS } from './cli-error.js'
import type { Participant } from './store/types.js'

export function unknownAddress(name: string, among = ''): CynapseError {
	return new CynapseError(`no active participant${among} is named "${name}"`, {
		code: 'unknown_address',
		exitCode: EXIT_UNKNOWN_ADDRESS,
	})
}

/** Lists every candidate by id, so each can still be addressed. */
export function ambiguousAddress(name: string, matches: Participant[], among = ''): CynapseError {
	const candidates = matches.map(({ id, kind, name, registeredBy }) => ({
		id,
		kind,
		name,
		...(registeredBy ? { registeredBy } : {}),
	}))
	const lines = candidates.map((c) => `  ${c.id}  ${c.kind}  ${c.name}`)
	return new CynapseError(
		[`"${name}" names ${matches.length} active participants${among}; address one by its id:`, ...lines].join('\n'),
		{ code: 'ambiguous_address', exitCode: EXIT_AMBIGUOUS_ADDRESS, details: { candidates } },
	)
}
