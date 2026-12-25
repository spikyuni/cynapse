// An in-memory `Store` that follows the cynapse contract. It backs the unit tests of
// the GUI's derivations, where a small hand-built world keeps each expectation readable;
// `src/server/store.test.ts` covers the real library on the real seed.

import { order } from './ids.ts'
import type {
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
	Store,
	UnreadCount,
	View,
	ViewFilter,
} from './model.ts'

type ChannelInput = {
	handle: string
	type: string
	title: string
	purpose?: string
	/** The id of the entry to branch from. */
	anchor?: string
	members?: { participant: string; role: string }[]
	refs?: string[]
	lifecycle?: string
	conventions?: string[]
}

export type MemoryStore = Store & {
	createChannel(input: ChannelInput): Promise<Channel>
	defineView(ref: string, view: Omit<View, 'channelId'>): Promise<void>
	pin(entryId: string): Promise<void>
	/** Like cynapse's, without the address channel. */
	registerParticipant(input: ParticipantInput): Promise<{ participant: Participant }>
	setLifecycle(ref: string, lifecycle: string): Promise<void>
	retractEntry(entryId: string, author: string): Promise<Entry>
}

type ParticipantInput = { key: string; kind: Participant['kind']; name: string; registeredBy?: string }

/** The id the double mints for the first participant of a name. */
export const id = (name: string) => `p:${name}`

/** Counting unread stops here, as cynapse's does. */
const UNREAD_CAP = 100

export function createMemoryStore(options: { now?: () => Date } = {}): MemoryStore {
	let clock = options.now ?? (() => new Date())
	let counter = 0
	const channels: Channel[] = []
	/** Every entry, in the order it was recorded. */
	const entries: Entry[] = []
	const keys = new Map<string, string>()
	const cursors = new Map<string, string>()
	const states: StateRecord[] = []
	const views: View[] = []
	const participants: Participant[] = []

	// Shaped like a DNA id: numbered in the order things are written.
	const nextId = () => `memstore/${++counter}`
	const now = () => {
		const d = clock()
		clock = () => new Date(d.getTime() + 60_000)
		return d.toISOString()
	}

	function findChannel(ref: string) {
		return channels.find((s) => s.id === ref || s.handle === ref || s.aliases.includes(ref))
	}
	function mustChannel(ref: string) {
		const channel = findChannel(ref)
		if (!channel) throw new Error(`no channel found for "${ref}"`)
		return channel
	}
	function findEntry(id: string) {
		return entries.find((e) => e.id === id)
	}
	function mustEntry(id: string) {
		const found = findEntry(id)
		if (!found) throw new Error(`no entry found for "${id}"`)
		return found
	}
	/** Like cynapse, naming a participant never creates one. */
	function mustKnow(...ids: (string | undefined)[]) {
		for (const given of ids) {
			if (given !== undefined && !participants.some((p) => p.id === given))
				throw Object.assign(new Error(`no participant found for "${given}"`), { code: 'not_found' })
		}
	}
	function matches(e: Entry, q: ViewFilter) {
		const isType = (type: string) => (type.endsWith('.*') ? e.type.startsWith(type.slice(0, -1)) : e.type === type)
		if (q.types?.length && !q.types.some(isType)) return false
		if (q.excludeTypes?.some(isType)) return false
		if (q.tags?.length && !q.tags.some((t) => e.tags.includes(t))) return false
		if (q.excludeTags?.some((t) => e.tags.includes(t))) return false
		if (q.authors?.length && !q.authors.includes(e.author)) return false
		return !q.excludeAuthors?.includes(e.author)
	}
	const inChannel = (channelId: string) => entries.filter((e) => e.channelId === channelId)
	const after = (e: Entry, id: string | undefined) => !id || order(e.id) > order(id)
	const cursorKey = (channelId: string, participant: string) => `${channelId} ${participant}`

	function restat(channel: Channel) {
		const all = inChannel(channel.id)
		const last = all.at(-1)
		channel.stats = {
			entries: all.filter((e) => !e.deleted).length,
			...(last && { last: last.id, lastAt: last.createdAt }),
		}
	}

	function write(channel: Channel, input: AppendInput): Entry {
		const existing = input.key === undefined ? undefined : keys.get(input.key)
		if (existing) return mustEntry(existing)
		const parent = input.parent ? mustEntry(input.parent) : undefined
		if (parent?.deleted) throw new Error(`${parent.id} was deleted, so it cannot be replied to`)
		mustKnow(input.author, ...(input.awaits ?? []), ...(input.mentions ?? []))
		const created: Entry = {
			id: nextId(),
			channelId: channel.id,
			channel: channel.handle,
			author: input.author,
			type: input.type,
			tags: [...new Set(input.tags ?? [])].sort(),
			...(parent && { parent: parent.id, root: parent.root ?? parent.id }),
			refs: input.refs ?? [],
			body: input.body ?? '',
			data: input.data,
			...(input.awaits?.length && { awaits: input.awaits }),
			createdAt: now(),
		}
		entries.push(created)
		if (input.key !== undefined) keys.set(input.key, created.id)
		restat(channel)
		return created
	}

	return {
		async createChannel(input) {
			const anchor = input.anchor ? mustEntry(input.anchor) : undefined
			const id = nextId()
			const channel: Channel = {
				id,
				handle: input.handle,
				kind: 'work',
				subjects: [],
				aliases: [],
				type: input.type,
				title: input.title,
				purpose: input.purpose,
				...(anchor && { anchor: { channelId: anchor.channelId, entryId: anchor.id } }),
				members: (input.members ?? []).map((m) => ({ ...m })),
				refs: input.refs ?? [],
				traits: { membership: 'open', wake: false },
				lifecycle: input.lifecycle ?? 'active',
				pinned: [],
				conventions: input.conventions ?? [],
				stats: { entries: 0 },
				createdAt: now(),
			}
			mustKnow(...channel.members.map((m) => m.participant))
			channels.push(channel)
			return channel
		},
		async defineView(ref, view) {
			views.push({ ...view, channelId: mustChannel(ref).id })
		},
		async pin(entryId) {
			const pinned = mustEntry(entryId)
			mustChannel(pinned.channelId).pinned.push(pinned.id)
		},
		async setLifecycle(ref, lifecycle) {
			mustChannel(ref).lifecycle = lifecycle
		},
		async registerParticipant({ key, kind, name, registeredBy }) {
			const known = participants.find((p) => p.key === key)
			if (known) return { participant: known }
			const namesakes = participants.filter((p) => p.name === name).length
			const mine = namesakes ? `${id(name)}~${namesakes + 1}` : id(name)
			const participant: Participant = {
				id: mine,
				kind,
				name,
				status: 'active',
				key,
				registeredBy: registeredBy ?? mine,
			}
			participants.push(participant)
			return { participant }
		},
		async retractEntry(entryId, author) {
			mustKnow(author)
			const target = mustEntry(entryId)
			const { data: _data, awaits: _awaits, ...kept } = target
			const retracted: Entry = { ...kept, tags: [], refs: [], body: '', deleted: { at: now(), by: author } }
			entries[entries.indexOf(target)] = retracted
			const channel = mustChannel(target.channelId)
			channel.pinned = channel.pinned.filter((id) => id !== entryId)
			restat(channel)
			return retracted
		},
		async listChannels(query: ListChannelsQuery = {}) {
			const anchoredIn = query.anchoredIn ? mustChannel(query.anchoredIn).id : undefined
			return channels.filter(
				(s) =>
					(!query.kind || s.kind === query.kind) &&
					(!query.type || s.type === query.type) &&
					(query.lifecycle ? s.lifecycle === query.lifecycle : query.includeDeleted || s.lifecycle !== 'deleted') &&
					(!anchoredIn || s.anchor?.channelId === anchoredIn),
			)
		},
		async getChannel(ref) {
			return findChannel(ref)
		},
		async children(ref) {
			const id = mustChannel(ref).id
			return channels.filter((s) => s.anchor?.channelId === id && s.lifecycle !== 'deleted')
		},
		async entries(ref, query: EntryQuery = {}) {
			mustKnow(query.unreadFor, ...(query.authors ?? []), ...(query.excludeAuthors ?? []))
			const channel = mustChannel(ref)
			let filter: ViewFilter | undefined
			if (query.view) {
				filter = views.find((v) => v.channelId === channel.id && v.name === query.view)?.filter
				if (!filter) throw new Error(`no view named "${query.view}" on channel ${ref}`)
			}
			const list = inChannel(channel.id).filter(
				(e) =>
					(query.includeDeleted || !e.deleted) &&
					after(e, query.after) &&
					matches(e, query) &&
					(!filter || matches(e, filter)),
			)
			return query.limit ? list.slice(0, query.limit) : list
		},
		async entry(entryId) {
			return findEntry(entryId)
		},
		async search(query: SearchQuery = {}) {
			mustKnow(...(query.authors ?? []), ...(query.excludeAuthors ?? []))
			const ids = query.channels?.map((s) => mustChannel(s).id)
			const list = entries.filter((e) => !e.deleted && (!ids || ids.includes(e.channelId)) && matches(e, query))
			return query.limit ? list.slice(0, query.limit) : list
		},
		async states(query: StateQuery = {}) {
			mustKnow(query.participant)
			const channelId = query.channel ? mustChannel(query.channel).id : undefined
			return states
				.filter(
					(r) =>
						(!channelId || r.channelId === channelId) &&
						(!query.type || r.type === query.type) &&
						(!query.status || r.status === query.status) &&
						(!query.participant || r.participant === query.participant),
				)
				.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.key.localeCompare(b.key))
		},
		async unread(participant) {
			mustKnow(participant)
			return channels
				.flatMap((s): UnreadCount[] => {
					if (!s.members.some((m) => m.participant === participant)) return []
					const cursor = cursors.get(cursorKey(s.id, participant))
					const count = inChannel(s.id).filter((e) => !e.deleted && e.author !== participant && after(e, cursor)).length
					if (!count) return []
					const more = count > UNREAD_CAP
					return [{ channelId: s.id, handle: s.handle, count: Math.min(count, UNREAD_CAP), ...(more && { more }) }]
				})
				.sort((a, b) => a.handle.localeCompare(b.handle))
		},
		async awaiting(participant) {
			mustKnow(participant)
			// Retracting the asking entry drops its `awaits`; retracting a reply brings the wait back.
			return entries.filter(
				(e) =>
					e.awaits?.includes(participant) &&
					!entries.some((reply) => reply.parent === e.id && reply.author === participant && !reply.deleted),
			)
		},
		async views(ref) {
			const id = mustChannel(ref).id
			return views.filter((v) => v.channelId === id)
		},
		async participants() {
			return [...participants].sort((a, b) => a.id.localeCompare(b.id))
		},
		async append(ref, input: AppendInput) {
			return write(mustChannel(ref), input)
		},
		async appendUnless(ref, input: AppendInput, unless: EntryMatch): Promise<ConditionalAppend> {
			const channel = mustChannel(ref)
			if (unless.types?.some((type) => type.endsWith('.*')))
				throw new Error('appendUnless takes exact types, not a prefix ending in .*')
			const retried = input.key === undefined ? undefined : keys.get(input.key)
			// A retracted entry says nothing, so it cannot be the one already written.
			const existing = inChannel(channel.id).find(
				(e) => !e.deleted && (!unless.parent || e.parent === unless.parent) && matches(e, unless),
			)
			if (existing && !retried) return { appended: false, existing }
			return { appended: true, entry: write(channel, input) }
		},
		async markRead(ref, participant, entryId): Promise<Member> {
			mustKnow(participant)
			const channel = mustChannel(ref)
			const key = cursorKey(channel.id, participant)
			const target = entryId ? mustEntry(entryId).id : channel.stats.last
			let cursor = cursors.get(key)
			// Like cynapse, a cursor only moves forward.
			if (target && (!cursor || order(target) > order(cursor))) {
				cursor = target
				cursors.set(key, cursor)
			}
			const member = channel.members.find((m) => m.participant === participant)
			if (member && cursor) member.cursor = cursor
			return { participant, role: member?.role ?? 'reader', ...(cursor && { cursor }) }
		},
		async setState(ref, input: SetStateInput, author) {
			const channel = mustChannel(ref)
			if (input.entryId) mustEntry(input.entryId)
			mustKnow(author, input.participant)
			const record: StateRecord = { ...input, channelId: channel.id, updatedAt: now() }
			const index = states.findIndex((r) => r.channelId === channel.id && r.key === input.key)
			if (index >= 0) states[index] = record
			else states.push(record)
			return record
		},
	}
}
