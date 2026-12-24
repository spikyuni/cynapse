// The part of the cynapse `Store` that the GUI reads and writes. The types are cynapse's
// own, so they cannot drift; `Store` narrows to the methods the GUI calls, which is all an
// in-memory test double has to implement.
import type { Store as CynapseStore } from 'cynapse'

export type {
	AppendInput,
	Channel,
	ConditionalAppend,
	Entry,
	EntryMatch,
	EntryQuery,
	ListChannelsQuery,
	Member,
	Participant,
	SearchQuery,
	SetStateInput,
	StateQuery,
	StateRecord,
	UnreadCount,
	View,
	ViewFilter,
} from 'cynapse'

/** An entry to link to: its channel's handle and its id. */
export type EntryPoint = { handle: string; entry: string }

export type Store = Pick<
	CynapseStore,
	| 'listChannels'
	| 'getChannel'
	| 'children'
	| 'entries'
	| 'entry'
	| 'search'
	| 'states'
	| 'unread'
	| 'awaiting'
	| 'views'
	| 'participants'
	| 'append'
	| 'appendUnless'
	| 'markRead'
	| 'setState'
>

/** The name of the participant the Council reads and writes as. */
export const COUNCIL = 'council'
