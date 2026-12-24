/**
 * The store contract. Everything above this line (the CLI, the seed, the viewer) talks to a
 * `Store`, which keeps what was said in DNA (ADR-0015).
 *
 * Every channel parameter named `ref` accepts a channel's id, its current handle, or any
 * handle it used to have. Every entry parameter accepts an entry id. Ids are minted by DNA,
 * such as `7f3k9m2q/1042`, and entries are ordered by when they were recorded.
 */

import type { SubjectId } from '../channel-key.js'

export type { SubjectId }

export type ParticipantKind = 'agent' | 'human' | 'service'

/**
 * Whether a participant is addressable. The runtime that registered it asserts this;
 * cynapse never measures it (ADR-0013, need 8).
 */
export type ParticipantStatus = 'active' | 'retired'

/** Anything that reads or writes: an agent, a person, a service. */
export interface Participant {
	/** A registered participant's is minted by DNA; an unregistered one's is the name it was given. */
	id: string
	kind: ParticipantKind
	/** A display name; not unique. `resolveAddress` matches it among active participants. */
	name: string
	status: ParticipantStatus
	/** The registration key, namespaced by the registrar (`cyberlegion:role/reviewer`). */
	key?: string
	/** The id of the `service` participant that registered this one; itself, for a registrar. */
	registeredBy?: string
}

/** What `addParticipant` takes: a bare participant, active and unregistered. */
export type NewParticipant = Pick<Participant, 'id' | 'kind' | 'name'>

export interface RegisterParticipantInput {
	/** Namespaced by the registrar: `<registrar>:<rest>`, such as `cyberlegion:role/reviewer`. */
	key: string
	kind: ParticipantKind
	name: string
	/**
	 * The id of the registrar, a `service` participant. Omit it for a registrar registering
	 * itself, which must then be a `service`.
	 */
	registeredBy?: string
}

/** A participant and its address channel, keyed by its id (ADR-0012). */
export interface RegisteredParticipant {
	participant: Participant
	channel: Channel
}

/** What `resolveAddress` returns. An unregistered participant has no address channel. */
export interface ResolvedAddress {
	participant: Participant
	channel?: Channel
}

export interface ResolveAddressOptions {
	/** Only participants of these kinds. */
	kinds?: ParticipantKind[]
}

export interface ParticipantQuery {
	status?: ParticipantStatus
	/** Only participants this registrar registered. */
	registeredBy?: string
}

export interface ChannelTraits {
	membership: 'open' | 'fixed'
	retention?: string
	/**
	 * Advice to the runtime: whether an entry landing here deserves waking a member.
	 * cynapse never wakes anyone (ADR-0013).
	 */
	wake: boolean
	defaultView?: string
}

export interface Member {
	participant: string
	role: string
	/** The last entry this member has read; absent when they have read nothing. */
	cursor?: string
}

/** The entry in another channel that a child channel branches from. */
export interface Anchor {
	channelId: string
	entryId: string
}

export interface ChannelStats {
	/** Entries that were not retracted. */
	/** How many entries say something, counted to 100. */
	entries: number
	/** There are more than `entries` counts. */
	more?: boolean
	/** The newest entry's id. */
	last?: string
	lastAt?: string
	/** Present only when the channel was read on behalf of a participant. */
	unread?: number
}

/**
 * What a channel is keyed by (ADR-0012). An address channel is keyed by something that can
 * receive messages, such as a participant, repository, project or folder, and has an owner.
 * A work channel is about a unit of work, and has members but no owner.
 */
export type ChannelKind = 'address' | 'work'

export interface Channel {
	id: string
	handle: string
	kind: ChannelKind
	/** The participant who triages an address channel; absent on a work channel. */
	owner?: string
	/** The subject keys the channel resolves from, the first one first. */
	subjects: SubjectId[]
	/** Handles this channel used to have; they still resolve. */
	aliases: string[]
	/** Namespaced and defined by the consumer, such as `sdd.mission`. */
	type: string
	title: string
	purpose?: string
	anchor?: Anchor
	members: Member[]
	/** Reference shorthands, such as `gh:spikyuni/cynapse#12`. */
	refs: string[]
	traits: ChannelTraits
	/** Such as `active`, `paused`, `reconciled` or `deleted`. */
	lifecycle: string
	/** Ids of the pinned entries. */
	pinned: string[]
	/** Names of the conventions that apply, plugin-prefixed. */
	conventions: string[]
	stats: ChannelStats
	createdAt: string
}

export interface Entry {
	id: string
	channelId: string
	/** The channel's current handle. */
	channel: string
	author: string
	type: string
	/** The current tags. */
	tags: string[]
	/** The entry this one replies to, in any channel. */
	parent?: string
	/** The first entry of the thread. */
	root?: string
	refs: string[]
	/** Markdown; empty when the entry has none, when it was retracted, or when read metadata-only. */
	body: string
	/** The typed payload; its shape is decided by `type`. */
	data?: Record<string, unknown>
	/** The participants this entry waits for an answer from. */
	awaits?: string[]
	/** The participants this entry names. They follow its thread. */
	mentions?: string[]
	/** Present when the body was changed after the entry was written. */
	edited?: { at: string; by: string }
	/** When DNA recorded it. */
	createdAt: string
	/**
	 * Present when the entry was retracted or erased: its words are hidden, and its place,
	 * author and replies stay. A retraction can be undone; `erased` cannot (ADR-0015).
	 */
	deleted?: { at?: string; by?: string; erased?: boolean }
}

export type StateStatus = 'open' | 'resolved'

/** What is true right now on a channel: a pending answer, a needs-input, a lease. */
export interface StateRecord {
	channelId: string
	/** Unique within the channel. */
	key: string
	type: string
	status: StateStatus
	/** The participant the record is waiting on or held by. */
	participant?: string
	entryId?: string
	value?: unknown
	updatedAt: string
}

export interface ViewFilter {
	/** Exact types, or a namespace prefix ending in `.*` (`sdd.*`). */
	types?: string[]
	excludeTypes?: string[]
	/** An entry matches when it carries any of these. */
	tags?: string[]
	/** An entry is excluded when it currently carries any of these, such as `cynapse.handled`. */
	excludeTags?: string[]
	authors?: string[]
	excludeAuthors?: string[]
}

/** A saved filter over a channel's entries, such as `distilled`. */
export interface View {
	channelId: string
	name: string
	filter: ViewFilter
}

export interface CreateChannelInput {
	handle: string
	type: string
	title: string
	author: string
	purpose?: string
	/** Branch from this entry. Creating it again returns the same channel. */
	anchor?: string
	/** A natural key, such as a DM's participants. Creating it again returns the same channel. */
	key?: string
	/**
	 * The subject the channel is about. Creating it again, from this key or an alias, returns
	 * the existing channel whatever its type.
	 */
	subject?: SubjectId
	/** Defaults to `work`. An address channel needs a `subject` and an `owner`. */
	kind?: ChannelKind
	/** The owner of an address channel. */
	owner?: string
	traits?: Partial<ChannelTraits>
	conventions?: string[]
	/** Defaults to `active`. */
	lifecycle?: string
	members?: NewMember[]
	refs?: string[]
}

/** A member `createChannel` adds; the role defaults to `member`. */
export interface NewMember {
	participant: string
	role?: string
}

export interface AppendInput {
	/** Supply to make the write safe to send again; it names this one write. */
	key?: string
	author: string
	type: string
	tags?: string[]
	/** The entry this one replies to, in any channel. */
	parent?: string
	refs?: string[]
	body?: string
	data?: Record<string, unknown>
	/** The participants this entry waits for an answer from. */
	awaits?: string[]
	/** The participants this entry names, so it counts as unread for them. No name is read out of the body. */
	mentions?: string[]
}

/** Which entries an `appendUnless` looks for in the channel. The fields are ANDed. */
export interface EntryMatch extends Pick<ViewFilter, 'types' | 'authors'> {
	/** Only direct replies to this entry. */
	parent?: string
}

/** What `appendUnless` did: wrote the entry, or found one already matching and wrote nothing. */
export type ConditionalAppend = { appended: true; entry: Entry } | { appended: false; existing: Entry }

export interface EntryQuery extends ViewFilter {
	/** Only entries recorded after this one. */
	after?: string
	limit?: number
	/** A view name; its filter is combined with the other options. */
	view?: string
	/** Only entries after this participant's cursor, and not written by them. */
	unreadFor?: string
	/** Start at the latest `cynapse.summary` entry. */
	fromSummary?: boolean
	/** Headers only: no body, no data. */
	metaOnly?: boolean
	/** Only entries in this thread (the first entry and every reply under it). */
	root?: string
	/** Include retracted and erased entries, hidden by default. */
	includeDeleted?: boolean
}

export interface SearchQuery extends ViewFilter {
	channels?: string[]
	limit?: number
	metaOnly?: boolean
}

export interface StateQuery {
	channel?: string
	type?: string
	status?: StateStatus
	participant?: string
}

export interface SetStateInput {
	key: string
	type: string
	status: StateStatus
	participant?: string
	entryId?: string
	value?: unknown
}

/** An address for a subject with no native ID, such as a folder; cynapse mints its key. */
export type RegisterAddressInput = Omit<CreateChannelInput, 'anchor' | 'key' | 'subject' | 'kind' | 'owner'> & {
	owner: string
}

export interface ListChannelsQuery {
	kind?: ChannelKind
	type?: string
	/** Only channels that branch from an entry of this channel. */
	anchoredIn?: string
	lifecycle?: string
	/** Include channels in the `deleted` lifecycle, hidden by default unless `lifecycle` asks for them. */
	includeDeleted?: boolean
}

export interface ChannelTree {
	channel: Channel
	children: ChannelTree[]
}

/** The agent's briefing: everything needed to start work on a channel, in one call. */
export interface Briefing {
	channel: Channel
	/** Open state records. */
	states: StateRecord[]
	pinned: Entry[]
	views: View[]
	children: Pick<Channel, 'id' | 'handle' | 'type' | 'title' | 'lifecycle'>[]
}

export interface UnreadCount {
	channelId: string
	handle: string
	count: number
	/** There are more than `count`: counting stopped. */
	more?: boolean
}

export interface ChannelChange {
	channelId: string
	handle: string
	/** The newest entry's id. */
	last?: string
}

/**
 * What `changes` returns: a new token to pass next time, and the channels that changed.
 * The token is opaque and local to one store.
 */
export interface Changes {
	token: string
	channels: ChannelChange[]
}

export interface EraseResult {
	entry: Entry
	/** What is attached and still holds content, as DNA names it. */
	left: { id: string; role: string | null; field: string | null }[]
	/** There may be more than `left` names. */
	moreLeft: boolean
	/** Copies of the store that may still hold the content. */
	copies: { record: string; place: string; at: string }[]
	/** This store is a copy, and the one it was made from may still hold the content. */
	copiedFromAnother: boolean
}

export interface DeletedChannel {
	channel: Channel
	/** How many entries were erased; 0 unless `erase` was asked. */
	erased: number
	/** What an erase could not reach, over all entries. */
	left: EraseResult['left']
	copies: EraseResult['copies']
}

export interface WaitOptions {
	/** Who waits; their own entries do not end the wait. */
	as: string
	timeoutMs: number
}

export interface Store {
	close(): Promise<void>

	// participants
	/**
	 * Inserts or updates a bare participant by id, outside the registry.
	 *
	 * @deprecated Use `registerParticipant`, which gives the participant a key and an address channel.
	 */
	addParticipant(participant: NewParticipant): Promise<Participant>
	/** Ordered by id. */
	participants(query?: ParticipantQuery): Promise<Participant[]>
	/**
	 * Creates or revives the participant of this key and its address channel. Registering an
	 * active key again is a no-op; the same key with a different kind fails with `id_conflict`.
	 */
	registerParticipant(input: RegisterParticipantInput): Promise<RegisteredParticipant>
	/** Marks the participant retired. It is never deleted. */
	retireParticipant(id: string, author: string): Promise<Participant>
	/** Renames the participant and its address handle; the old handle stays as an alias. */
	renameParticipant(id: string, name: string, author: string): Promise<Participant>
	/**
	 * The one active participant whose id, name, or address channel's handle or alias is
	 * exactly `name`. More than one fails with `ambiguous_address`, listing the candidates in
	 * `details.candidates`; none fails with `unknown_address`.
	 */
	resolveAddress(name: string, options?: ResolveAddressOptions): Promise<ResolvedAddress>

	// channels
	createChannel(input: CreateChannelInput): Promise<Channel>
	/** Registers an address channel keyed by a `cynapse` subject it mints, so each call makes a new one. */
	registerAddress(input: RegisterAddressInput): Promise<Channel>
	getChannel(ref: string, options?: { as?: string }): Promise<Channel | undefined>
	/** The channel keyed by this subject, by its first key or an alias. */
	getChannelBySubject(subject: SubjectId): Promise<Channel | undefined>
	/** Adds an alias key, as when the subject moved and its store gave it a new native ID. */
	addSubject(ref: string, subject: SubjectId, author: string): Promise<Channel>
	/** Changes an address channel's owner. */
	setOwner(ref: string, owner: string, author: string): Promise<Channel>
	listChannels(query?: ListChannelsQuery): Promise<Channel[]>
	children(ref: string): Promise<Channel[]>
	tree(ref?: string): Promise<ChannelTree[]>
	brief(ref: string, options?: { as?: string }): Promise<Briefing>
	renameChannel(ref: string, handle: string, author: string): Promise<Channel>
	addMember(ref: string, participant: string, role: string, author: string): Promise<Member>
	addRef(ref: string, contextRef: string, author: string): Promise<Channel>
	pin(entryId: string, author: string): Promise<Entry>
	/** Moves the channel to a lifecycle state; `deleted` is reserved for `deleteChannel`. */
	setLifecycle(ref: string, lifecycle: string, author: string): Promise<Channel>
	/**
	 * Moves the channel to the `deleted` lifecycle, which listings hide and `setLifecycle`
	 * undoes. With `erase`, it also erases every entry for good.
	 */
	deleteChannel(ref: string, author: string, options?: { erase?: boolean }): Promise<DeletedChannel>
	defineView(ref: string, name: string, filter: ViewFilter, author: string): Promise<View>
	views(ref: string): Promise<View[]>

	// entries
	append(ref: string, input: AppendInput): Promise<Entry>
	/**
	 * Appends only if no entry in the channel matches `unless`, checked in the same step as the
	 * write, so of two racing writers at most one lands. A retracted entry does not count.
	 */
	appendUnless(ref: string, input: AppendInput, unless: EntryMatch): Promise<ConditionalAppend>
	/**
	 * Changes the body. Refused with `deleted` on a retracted or erased entry, and with
	 * `edit_conflict` when another edit got there first.
	 */
	editEntry(entryId: string, change: { body: string }, author: string): Promise<Entry>
	entry(entryId: string): Promise<Entry | undefined>
	entries(ref: string, query?: EntryQuery): Promise<Entry[]>
	search(query?: SearchQuery): Promise<Entry[]>
	/** Hides an entry's words; `restoreEntry` brings them back. Retracting it again is a no-op. */
	retractEntry(entryId: string, author: string): Promise<Entry>
	/** Undoes a retraction. */
	restoreEntry(entryId: string, author: string): Promise<Entry>
	/** Removes an entry's content for good, every version of it. */
	eraseEntry(entryId: string, author: string): Promise<EraseResult>
	addTags(entryId: string, tags: string[], author: string): Promise<Entry>
	removeTags(entryId: string, tags: string[], author: string): Promise<Entry>

	// read state
	/** Moves the participant's cursor forward, to `entryId` or the channel's newest entry. */
	markRead(ref: string, participant: string, entryId?: string): Promise<Member>
	unread(participant: string): Promise<UnreadCount[]>
	/** The entries that wait for this participant and have no answer. */
	awaiting(participant: string): Promise<Entry[]>
	/**
	 * The first entry after `entryId` in its thread that `as` did not write, waiting for one
	 * until the timeout, which fails with `timeout`.
	 */
	wait(entryId: string, options: WaitOptions): Promise<Entry>
	/**
	 * The channels that changed after `since`, sorted by handle, and a token to pass next
	 * time. Without `since`, every channel. A token from another store fails with
	 * `foreign_token`, and one it cannot read with `invalid_token`.
	 */
	changes(since?: string): Promise<Changes>

	// state records
	setState(ref: string, input: SetStateInput, author: string): Promise<StateRecord>
	states(query?: StateQuery): Promise<StateRecord[]>
}
