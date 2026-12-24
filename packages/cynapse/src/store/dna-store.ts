/**
 * The store on DNA (ADR-0015). cynapse's things are written as datums:
 *
 * - A participant and a channel are datums that are members of the sets `participants` and
 *   `channels`; their name, owner, lifecycle and so on are facts about them.
 * - A message is a member of its channel, and connects its channel, type, author, what it
 *   answers and the first message of its thread. Its words are the fact `text`.
 * - A subject key, a registration key, a readable handle and a retry key are DNA handles.
 *   DNA does not force a handle to be unique, so whatever must exist once is captured
 *   `unless` its handle is there.
 *
 * DNA records who captured each datum and when, so no change is written a second time as a log.
 */

import { isDeepStrictEqual } from 'node:util'
import type { Datum, Member as DnaMember, Fact, FieldState, NewDatum, Unless } from '@cyberuni/dna'
import { channelKey, type SubjectId } from '../channel-key.js'
import { CynapseError, EXIT_AMBIGUOUS_ADDRESS, EXIT_TIMEOUT, EXIT_UNKNOWN_ADDRESS } from '../cli-error.js'
import { ASKED, type Id, isRefusal, Network, type NetworkOptions, type Words } from './network.js'
import type {
	AppendInput,
	Briefing,
	Changes,
	Channel,
	ChannelKind,
	ChannelTraits,
	ChannelTree,
	ConditionalAppend,
	CreateChannelInput,
	DeletedChannel,
	Entry,
	EntryMatch,
	EntryQuery,
	EraseResult,
	ListChannelsQuery,
	Member,
	NewParticipant,
	Participant,
	ParticipantKind,
	ParticipantQuery,
	ParticipantStatus,
	RegisterAddressInput,
	RegisteredParticipant,
	RegisterParticipantInput,
	ResolveAddressOptions,
	ResolvedAddress,
	SearchQuery,
	SetStateInput,
	StateQuery,
	StateRecord,
	StateStatus,
	Store,
	UnreadCount,
	View,
	ViewFilter,
	WaitOptions,
} from './types.js'

export type DnaStoreOptions = NetworkOptions

/** The reserved tag that marks an entry on an address channel as handled by its owner. */
export const HANDLED_TAG = 'cynapse.handled'

/** The lifecycle `deleteChannel` sets; listings hide it unless asked. */
const DELETED = 'deleted'
/** What a retraction puts in place of a message's words. */
export const REMOVED = 'cynapse:removed'
const DEFAULT_TRAITS: ChannelTraits = { membership: 'open', wake: false }
/** Counting unread stops here, and says that there are more. */
const UNREAD_CAP = 100
const PAGE = 1000
const TOKEN_PREFIX = 'cyn2.'

/** What a channel's `info` fact holds. */
interface ChannelInfo {
	type: string
	title: string
	purpose?: string
	kind: ChannelKind
	traits: ChannelTraits
	conventions: string[]
	anchor?: { channelId: string; entryId: string }
}

/** What a participant's `info` fact holds. */
interface ParticipantInfo {
	/** The public id of an unregistered participant; a registered one's is its datum's. */
	ref?: string
	kind: ParticipantKind
	key?: string
	/** `self` for a registrar that registered itself. */
	registeredBy?: string
}

interface KnownParticipant extends Participant {
	datum: Id
}

/** A channel as its facts say, without the counts that need its messages. */
interface ChannelRecord {
	id: Id
	info: ChannelInfo
	handle: string
	owner?: Id
	lifecycle: string
	aliases: string[]
	subjects: SubjectId[]
	members: { participant: Id; role: string }[]
	refs: string[]
	pinned: Id[]
	cursors: Map<Id, Id>
	createdAt: string
	/** Every fact of the channel, by field. */
	facts: Map<Id, Fact[]>
}

/** A message as DNA gives it, before ids are turned into names. */
interface Message {
	id: Id
	channel: Id
	type: Id
	author: Id
	parent?: Id
	thread?: Id
	createdAt: string
	text?: Fact
	erased: boolean
	data?: Fact
	refs?: Fact
	tags: Fact[]
	dealtWith: Fact[]
	awaits: Fact[]
	mentions: Fact[]
	followers: Id[]
	/** The recording that wrote the message: what it holds was said at the start. */
	recording: Id
}

/** The fact that someone is done with a wait, or with a message. */
function dealtWith(thing: Id, by: Id): NewDatum {
	return { connects: { subject: thing, field: 'dealt with', value: by } }
}

/** A question that finds another replacement of a text, so that two cannot both replace it. */
function replaced(text: Id): Unless {
	return { do: 'connecting', connects: [{ to: text, role: 'replaces' }], asked: ASKED }
}

export class DnaStore implements Store {
	readonly #net: Network
	readonly #types = new Map<Id, string>()
	#participants = new Map<Id, KnownParticipant>()

	constructor(options: DnaStoreOptions) {
		this.#net = new Network(options)
	}

	/** DNA's service belongs to the store, not to this process: closing only ends this handle. */
	async close(): Promise<void> {
		this.#net.close()
	}

	// ── participants ────────────────────────────────────────────────────────────

	/** @deprecated Use `registerParticipant`. */
	async addParticipant(participant: NewParticipant): Promise<Participant> {
		const { id, kind, name } = participant
		const known = await this.#findParticipant(id)
		if (!known) {
			const datum = await this.#ensureParticipant(id, kind, name)
			return this.#publicParticipant(await this.#requireParticipantDatum(datum))
		}
		const { words, self } = await this.#net.boot()
		const state = await this.#state(known.datum)
		if (known.kind !== kind) {
			const info = parse<ParticipantInfo>(newest(state.get(words.info))?.content)
			await this.#setFact(known.datum, words.info, JSON.stringify({ ...info, kind }), self, state.get(words.info))
		}
		if (known.name !== name) await this.#setFact(known.datum, 'name', name, self, state.get('name'))
		this.#participants.delete(known.datum)
		return this.#publicParticipant(await this.#requireParticipantDatum(known.datum))
	}

	async participants(query: ParticipantQuery = {}): Promise<Participant[]> {
		const all = await this.#loadParticipants()
		return all
			.filter((p) => !query.status || p.status === query.status)
			.filter((p) => !query.registeredBy || p.registeredBy === query.registeredBy)
			.map((p) => this.#publicParticipant(p))
			.sort((a, b) => compare(a.id, b.id))
	}

	async registerParticipant(input: RegisterParticipantInput): Promise<RegisteredParticipant> {
		validateParticipantKey(input.key)
		const name = validateParticipantName(input.name)
		const { words, self } = await this.#net.boot()
		const registrar = input.registeredBy === undefined ? undefined : await this.#findParticipant(input.registeredBy)
		const handle = `key:${input.key}`
		let existing = await this.#byHandle(handle)
		if (input.registeredBy === undefined || (existing && input.registeredBy === existing)) {
			if (input.kind !== 'service') {
				throw new CynapseError(
					`only a service registers itself; ${input.key} is ${article(input.kind)}, so pass the registrar`,
					{ code: 'invalid_input' },
				)
			}
		} else {
			if (!registrar) {
				throw new CynapseError(`no participant found for registrant "${input.registeredBy}"`, { code: 'not_found' })
			}
			if (registrar.kind !== 'service') {
				throw new CynapseError(
					`registrant ${input.registeredBy} is ${article(registrar.kind)}; a registrar is a service`,
					{ code: 'invalid_input' },
				)
			}
		}
		const by = registrar?.datum ?? self
		if (!existing) {
			const info: ParticipantInfo = {
				kind: input.kind,
				key: input.key,
				registeredBy: input.registeredBy ?? 'self',
			}
			existing = await this.#createParticipant(info, name, handle, by)
		}
		const state = await this.#state(existing)
		const info = parse<ParticipantInfo>(newest(state.get(words.info))?.content)
		if (info.kind !== input.kind) {
			throw new CynapseError(`the key ${input.key} is already registered with a different kind`, {
				code: 'id_conflict',
			})
		}
		// A revived participant keeps its name and address channel; renaming is its own act.
		if (newest(state.get(words.status))?.content === 'retired') {
			await this.#setFact(existing, words.status, 'active', by, state.get(words.status))
		}
		this.#participants.delete(existing)
		const participant = await this.#requireParticipantDatum(existing)
		const subject = addressOf(participant.id)
		let channelId = await this.#byHandle(channelKey(subject))
		if (!channelId) {
			const address = await this.createChannel({
				handle: await this.#addressHandle(participant.name, participant.id),
				type: 'cynapse.participant',
				title: participant.name,
				author: registrar ? registrar.id : participant.id,
				subject,
				kind: 'address',
				owner: participant.id,
			})
			channelId = address.id
		}
		return { participant: this.#publicParticipant(participant), channel: await this.#channel(channelId) }
	}

	async retireParticipant(id: string, author: string): Promise<Participant> {
		const participant = await this.#requireParticipant(id)
		if (participant.status !== 'retired') {
			await this.#requireAddress(participant, 'retired')
			const { words } = await this.#net.boot()
			const state = await this.#state(participant.datum)
			await this.#setFact(
				participant.datum,
				words.status,
				'retired',
				await this.#author(author),
				state.get(words.status),
			)
			this.#participants.delete(participant.datum)
		}
		return this.#publicParticipant(await this.#requireParticipantDatum(participant.datum))
	}

	async renameParticipant(id: string, name: string, author: string): Promise<Participant> {
		const to = validateParticipantName(name)
		const participant = await this.#requireParticipant(id)
		if (participant.name !== to) {
			const channelId = await this.#requireAddress(participant, 'renamed')
			const by = await this.#author(author)
			await this.renameChannel(channelId, await this.#addressHandle(to, participant.id, channelId), author)
			const state = await this.#state(participant.datum)
			await this.#setFact(participant.datum, 'name', to, by, state.get('name'))
			this.#participants.delete(participant.datum)
		}
		return this.#publicParticipant(await this.#requireParticipantDatum(participant.datum))
	}

	/**
	 * An exact match, never fuzzy: a fuzzy match with one candidate today silently routes
	 * elsewhere tomorrow (ADR-0013, need 1). The id matches too, so every candidate an
	 * ambiguity lists can still be addressed.
	 */
	async resolveAddress(name: string, options: ResolveAddressOptions = {}): Promise<ResolvedAddress> {
		const all = await this.#loadParticipants()
		const channelId = await this.#byHandle(`channel:${name}`)
		const addressed = channelId
			? (await this.#record(channelId))?.subjects.find((s) => s.store === 'cynapse')?.nativeId
			: undefined
		const matches = all
			.filter((p) => p.status === 'active')
			.filter((p) => p.id === name || p.name === name || p.id === addressed)
			.filter((p) => !options.kinds?.length || options.kinds.includes(p.kind))
			.sort((a, b) => compare(a.id, b.id))
		const among = options.kinds?.length ? ` of kind ${options.kinds.join(' or ')}` : ''
		const [first] = matches
		if (!first) {
			throw new CynapseError(`no active participant${among} is named "${name}"`, {
				code: 'unknown_address',
				exitCode: EXIT_UNKNOWN_ADDRESS,
			})
		}
		if (matches.length > 1) {
			const candidates = matches.map(({ id, kind, name, registeredBy }) => ({
				id,
				kind,
				name,
				...(registeredBy ? { registeredBy } : {}),
			}))
			const lines = candidates.map(
				(c) => `  ${c.id}  ${c.kind}  ${c.name}${c.registeredBy ? `  registered by ${c.registeredBy}` : ''}`,
			)
			throw new CynapseError(
				[`"${name}" names ${matches.length} active participants${among}; address one by its id:`, ...lines].join('\n'),
				{ code: 'ambiguous_address', exitCode: EXIT_AMBIGUOUS_ADDRESS, details: { candidates } },
			)
		}
		const address = await this.#byHandle(channelKey(addressOf(first.id)))
		return {
			participant: this.#publicParticipant(first),
			...(address ? { channel: await this.#channel(address) } : {}),
		}
	}

	// ── channels ────────────────────────────────────────────────────────────────

	async createChannel(input: CreateChannelInput): Promise<Channel> {
		const kind = validateKind(input)
		const { words } = await this.#net.boot()
		const anchor = input.anchor ? await this.#requireMessage(input.anchor) : undefined
		const identity = input.subject
			? channelKey(input.subject)
			: anchor
				? `anchor:${anchor.id}`
				: input.key
					? `chkey:${input.key}`
					: undefined
		let id = identity ? await this.#byHandle(identity) : undefined
		if (!id) {
			validateHandle(input.handle)
			const author = await this.#author(input.author)
			const owner = input.owner ? await this.#author(input.owner) : undefined
			const traits = { ...DEFAULT_TRAITS, ...input.traits }
			const info: ChannelInfo = {
				type: input.type,
				title: input.title,
				...(input.purpose ? { purpose: input.purpose } : {}),
				kind,
				traits,
				conventions: input.conventions ?? [],
				...(anchor ? { anchor: { channelId: anchor.channel, entryId: anchor.id } } : {}),
			}
			const members = new Map<Id, string>()
			if (owner) members.set(owner, 'owner')
			for (const member of input.members ?? []) {
				if (!member.participant) throw new CynapseError('a member needs a participant id', { code: 'invalid_input' })
				const datum = await this.#author(member.participant)
				if (datum !== owner) members.set(datum, member.role || 'member')
			}
			const fact = (field: Id, content: string, more: Record<string, Id> = {}): NewDatum => ({
				content,
				connects: { subject: '#channel', field, ...more },
			})
			const handles = [`channel:${input.handle}`, ...(identity ? [identity] : [])]
			const unless: Unless[] = handles.map((handle) => ({ do: 'handle', handle, asked: ASKED }))
			try {
				const { keys } = await this.#net.ask({
					do: 'capture',
					by: author,
					unless,
					datums: [
						{ key: 'channel', ...(anchor ? { connects: { [words.anchor]: anchor.id } } : {}) },
						{ connects: { member: '#channel', set: words.channels } },
						fact(words.info, JSON.stringify(info)),
						fact(words.handle, input.handle),
						fact(words.lifecycle, input.lifecycle ?? 'active'),
						...(owner ? [fact(words.owner, input.kind ?? 'address', { value: owner })] : []),
						...(input.subject ? [fact(words['subject key'], JSON.stringify(subjectOf(input.subject)))] : []),
						...[...members].map(([value, role]) => fact(words.member, role, { value })),
						...(input.refs ?? []).map((ref) => fact(words.ref, ref)),
						...handles.flatMap((handle, i) => aliasDatums(handle, '#channel', `h${i}`)),
					],
				})
				return this.#toChannel(await this.#requireRecord(keys.channel as Id), undefined, true)
			} catch (error) {
				if (!isRefusal(error, 'already-there')) throw error
				id = identity ? await this.#byHandle(identity) : undefined
				if (!id) throw new CynapseError(`channel handle "${input.handle}" is already taken`, { code: 'handle_taken' })
			}
		}
		// The key makes creation idempotent: two agents opening the same channel at once end up
		// in one channel, not two.
		const stored = await this.#requireRecord(id)
		const field = await this.#createConflict(stored, input, kind)
		if (field) {
			const source = input.subject ? 'subject' : anchor ? 'anchor' : 'key'
			throw new CynapseError(`the channel of this ${source} already exists and differs in ${field}`, {
				code: 'id_conflict',
			})
		}
		for (const member of input.members ?? []) {
			const datum = await this.#author(member.participant)
			if (!stored.members.some((m) => m.participant === datum)) {
				await this.addMember(id, member.participant, member.role || 'member', input.author)
			}
		}
		for (const ref of input.refs ?? []) if (!stored.refs.includes(ref)) await this.addRef(id, ref, input.author)
		return this.#channel(id)
	}

	/**
	 * The first field in which a repeated create differs from the stored channel. A subject's
	 * channel is shared by every consumer that works on the subject (ADR-0012), so only a
	 * contradiction about the subject itself, its kind or owner, conflicts.
	 */
	async #createConflict(
		stored: ChannelRecord,
		input: CreateChannelInput,
		kind: ChannelKind,
	): Promise<string | undefined> {
		if (stored.info.kind !== kind) return 'kind'
		const owner = input.owner ? await this.#author(input.owner) : undefined
		if (stored.owner !== owner) return 'owner'
		if (input.subject) return undefined
		if ((await this.#byHandle(`channel:${input.handle}`)) !== stored.id) return 'handle'
		if (stored.info.type !== input.type) return 'type'
		if (stored.info.title !== input.title) return 'title'
		if (!isDeepStrictEqual(stored.info.traits, { ...DEFAULT_TRAITS, ...input.traits })) return 'traits'
		return undefined
	}

	async registerAddress(input: RegisterAddressInput): Promise<Channel> {
		return this.createChannel({
			...input,
			subject: { store: 'cynapse', nativeId: crypto.randomUUID() },
			kind: 'address',
		})
	}

	async getChannel(ref: string, options: { as?: string } = {}): Promise<Channel | undefined> {
		const id = await this.#findChannelId(ref)
		return id ? this.#channel(id, options.as) : undefined
	}

	async getChannelBySubject(subject: SubjectId): Promise<Channel | undefined> {
		const id = await this.#byHandle(channelKey(subject))
		return id ? this.#channel(id) : undefined
	}

	async addSubject(ref: string, subject: SubjectId, author: string): Promise<Channel> {
		const id = await this.#requireChannelId(ref)
		const key = channelKey(subject)
		const holder = await this.#byHandle(key)
		if (holder === id) return this.#channel(id)
		const { words } = await this.#net.boot()
		if (!holder) {
			try {
				await this.#net.ask({
					do: 'capture',
					by: await this.#author(author),
					unless: [{ do: 'handle', handle: key, asked: ASKED }],
					datums: [
						{ content: JSON.stringify(subjectOf(subject)), connects: { subject: id, field: words['subject key'] } },
						...aliasDatums(key, id, 'h'),
					],
				})
				return this.#channel(id)
			} catch (error) {
				if (!isRefusal(error, 'already-there')) throw error
			}
		}
		if ((await this.#byHandle(key)) === id) return this.#channel(id)
		throw new CynapseError(`subject ${key} already keys another channel`, { code: 'subject_taken' })
	}

	async setOwner(ref: string, owner: string, author: string): Promise<Channel> {
		const id = await this.#requireChannelId(ref)
		const record = await this.#requireRecord(id)
		if (record.info.kind !== 'address') {
			throw new CynapseError(`channel ${ref} is a work channel, which has no owner`, { code: 'not_address' })
		}
		const { words } = await this.#net.boot()
		const by = await this.#author(author)
		const to = await this.#author(owner)
		await this.#setFact(id, words.owner, record.info.kind, by, record.facts.get(words.owner), { value: to })
		const role = (who: Id) => record.members.find((m) => m.participant === who)?.role
		if (role(to) !== 'owner') await this.#member(id, to, 'owner', by)
		if (record.owner && record.owner !== to) await this.#member(id, record.owner, 'member', by)
		return this.#channel(id)
	}

	async listChannels(query: ListChannelsQuery = {}): Promise<Channel[]> {
		const anchoredIn = query.anchoredIn ? await this.#requireChannelId(query.anchoredIn) : undefined
		const records = (await this.#records())
			.filter((r) => !query.kind || r.info.kind === query.kind)
			.filter((r) => !query.type || r.info.type === query.type)
			.filter((r) =>
				query.lifecycle ? r.lifecycle === query.lifecycle : query.includeDeleted || r.lifecycle !== DELETED,
			)
			.filter((r) => !anchoredIn || r.info.anchor?.channelId === anchoredIn)
		return Promise.all(records.map((record) => this.#toChannel(record)))
	}

	async children(ref: string): Promise<Channel[]> {
		return this.listChannels({ anchoredIn: ref })
	}

	async tree(ref?: string): Promise<ChannelTree[]> {
		const all = await this.listChannels({ includeDeleted: true })
		const build = (channel: Channel): ChannelTree => ({
			channel,
			children: all.filter((c) => c.anchor?.channelId === channel.id && c.lifecycle !== DELETED).map(build),
		})
		if (ref) {
			const id = await this.#requireChannelId(ref)
			return all.filter((c) => c.id === id).map(build)
		}
		return all.filter((c) => !c.anchor && c.lifecycle !== DELETED).map(build)
	}

	async brief(ref: string, options: { as?: string } = {}): Promise<Briefing> {
		const id = await this.#requireChannelId(ref)
		const channel = await this.#channel(id, options.as)
		const pinned = await Promise.all(channel.pinned.map((entry) => this.entry(entry)))
		return {
			channel,
			states: await this.states({ channel: id, status: 'open' }),
			pinned: pinned.filter((entry): entry is Entry => entry !== undefined && !entry.deleted),
			views: await this.views(id),
			children: (await this.children(id)).map(({ id, handle, type, title, lifecycle }) => ({
				id,
				handle,
				type,
				title,
				lifecycle,
			})),
		}
	}

	async renameChannel(ref: string, handle: string, author: string): Promise<Channel> {
		const id = await this.#requireChannelId(ref)
		validateHandle(handle)
		const record = await this.#requireRecord(id)
		if (record.handle === handle) return this.#channel(id)
		const { words } = await this.#net.boot()
		const taken = () => new CynapseError(`channel handle "${handle}" is already taken`, { code: 'handle_taken' })
		const key = `channel:${handle}`
		const holder = await this.#byHandle(key)
		if (holder && holder !== id) throw taken()
		const old = record.facts.get(words.handle)
		try {
			await this.#net.ask({
				do: 'capture',
				by: await this.#author(author),
				...(holder ? {} : { unless: [{ do: 'handle' as const, handle: key, asked: ASKED }] }),
				datums: [
					{ content: handle, connects: { subject: id, field: words.handle, ...follows(old) } },
					{ content: record.handle, connects: { subject: id, field: words.alias } },
					...(holder ? [] : aliasDatums(key, id, 'h')),
				],
			})
		} catch (error) {
			if (isRefusal(error, 'already-there')) throw taken()
			throw error
		}
		return this.#channel(id)
	}

	async addMember(ref: string, participant: string, role: string, author: string): Promise<Member> {
		const id = await this.#requireChannelId(ref)
		const datum = await this.#author(participant)
		await this.#member(id, datum, role, await this.#author(author))
		const cursor = (await this.#requireRecord(id)).cursors.get(datum)
		return { participant, role, ...(cursor ? { cursor } : {}) }
	}

	async addRef(ref: string, contextRef: string, author: string): Promise<Channel> {
		const id = await this.#requireChannelId(ref)
		const record = await this.#requireRecord(id)
		if (!record.refs.includes(contextRef)) {
			const { words } = await this.#net.boot()
			await this.#addFact(id, words.ref, contextRef, await this.#author(author))
		}
		return this.#channel(id)
	}

	async pin(entryId: string, author: string): Promise<Entry> {
		const message = await this.#requireLive(entryId, 'pinned')
		const { words } = await this.#net.boot()
		const record = await this.#requireRecord(message.channel)
		if (!record.pinned.includes(message.id)) {
			await this.#net.ask({
				do: 'capture',
				by: await this.#author(author),
				datums: [{ connects: { subject: message.channel, field: words.pin, value: message.id } }],
			})
		}
		return this.#toEntry(message)
	}

	async setLifecycle(ref: string, lifecycle: string, author: string): Promise<Channel> {
		if (lifecycle === DELETED) {
			throw new CynapseError('the deleted lifecycle is set by deleteChannel', {
				code: 'invalid_input',
				help: 'run `cynapse channel delete <channel>` instead',
			})
		}
		const id = await this.#requireChannelId(ref)
		await this.#setLifecycle(id, lifecycle, await this.#author(author))
		return this.#channel(id)
	}

	async #setLifecycle(id: Id, lifecycle: string, by: Id): Promise<void> {
		const { words } = await this.#net.boot()
		const record = await this.#requireRecord(id)
		if (record.lifecycle !== lifecycle) {
			await this.#setFact(id, words.lifecycle, lifecycle, by, record.facts.get(words.lifecycle))
		}
	}

	async deleteChannel(ref: string, author: string, options: { erase?: boolean } = {}): Promise<DeletedChannel> {
		const id = await this.#requireChannelId(ref)
		await this.#setLifecycle(id, DELETED, await this.#author(author))
		const result: Omit<DeletedChannel, 'channel'> = { erased: 0, left: [], copies: [] }
		if (options.erase) {
			for (const message of await this.#messages(id)) {
				if (message.erased) continue
				const erased = await this.#erase(message, author)
				result.erased++
				result.left.push(...erased.left)
				result.copies = erased.copies
			}
		}
		return { channel: await this.#channel(id), ...result }
	}

	async defineView(ref: string, name: string, filter: ViewFilter, author: string): Promise<View> {
		const id = await this.#requireChannelId(ref)
		const { words } = await this.#net.boot()
		await this.#addFact(id, words.view, JSON.stringify({ name, filter }), await this.#author(author))
		return { channelId: id, name, filter }
	}

	async views(ref: string): Promise<View[]> {
		const id = await this.#requireChannelId(ref)
		const { words } = await this.#net.boot()
		const record = await this.#requireRecord(id)
		const views = latestBy(
			(record.facts.get(words.view) ?? []).map((fact) => parse<Omit<View, 'channelId'>>(fact.content)),
			(view) => view.name,
		)
		return views.map((view) => ({ channelId: id, ...view })).sort((a, b) => compare(a.name, b.name))
	}

	// ── entries ─────────────────────────────────────────────────────────────────

	async append(ref: string, input: AppendInput): Promise<Entry> {
		const channelId = await this.#requireChannelId(ref)
		return (await this.#append(channelId, input, [])).entry
	}

	async appendUnless(ref: string, input: AppendInput, match: EntryMatch): Promise<ConditionalAppend> {
		const channelId = await this.#requireChannelId(ref)
		const { words } = await this.#net.boot()
		if (match.types?.some((type) => type.endsWith('.*'))) {
			throw new CynapseError('appendUnless takes exact types, not a prefix ending in .*', { code: 'invalid_input' })
		}
		const parent = match.parent ? (await this.#requireMessage(match.parent)).id : undefined
		const types = match.types?.length ? await Promise.all(match.types.map((t) => this.#type(t))) : [undefined]
		const authors = match.authors?.length ? await Promise.all(match.authors.map((a) => this.#author(a))) : [undefined]
		const unless: Unless[] = types.flatMap((type) =>
			authors.map((author) => ({
				do: 'connecting' as const,
				connects: [
					{ to: channelId, role: words.channel },
					...(type ? [{ to: type, role: words['entry type'] }] : []),
					...(author ? [{ to: author, role: words.author }] : []),
					...(parent ? [{ to: parent, role: 'answers' }] : []),
				],
				// A retracted entry says nothing, so it cannot be the one already written.
				without: [{ role: words.retracted }],
				asked: ASKED,
			})),
		)
		const written = await this.#append(channelId, input, unless)
		return written.appended ? { appended: true, entry: written.entry } : { appended: false, existing: written.entry }
	}

	async #append(channelId: Id, input: AppendInput, unless: Unless[]): Promise<{ appended: boolean; entry: Entry }> {
		const { words } = await this.#net.boot()
		const handle = input.key === undefined ? undefined : `message:${input.key}`
		if (handle) {
			const existing = await this.#byHandle(handle)
			// A retry of the write that already landed is that write, not a conflict with it.
			if (existing) return { appended: true, entry: await this.#retried(existing, channelId, input) }
		}
		const author = await this.#author(input.author)
		const tags = normalizeTags(input.tags)
		const owner = tags.includes(HANDLED_TAG) ? await this.#guardHandled(channelId, author) : undefined
		const parent = input.parent ? await this.#requireLive(input.parent, 'replied to') : undefined
		const awaits = await Promise.all((input.awaits ?? []).map((participant) => this.#author(participant)))
		const mentions = await Promise.all((input.mentions ?? []).map((participant) => this.#author(participant)))
		const followers = [...new Set([...(parent ? [...parent.followers, parent.author] : []), ...mentions])].filter(
			(follower) => follower !== author,
		)
		// An answer ends the wait for its writer, and for no one else.
		const answered = parent?.awaits.filter((wait) => wait.connects.value?.[0] === author) ?? []
		const type = await this.#type(input.type)
		const thread = parent ? (parent.thread ?? parent.id) : undefined
		const fact = (field: Id, content: string): NewDatum => ({ content, connects: { subject: '#message', field } })
		try {
			const { keys } = await this.#net.ask({
				do: 'capture',
				by: author,
				unless: [...(handle ? [{ do: 'handle' as const, handle, asked: ASKED }] : []), ...unless],
				datums: [
					{
						key: 'message',
						connects: {
							[words.channel]: channelId,
							[words['entry type']]: type,
							[words.author]: author,
							...(parent && thread ? { answers: parent.id, [words.thread]: thread } : {}),
							...(followers.length ? { [words.follower]: followers } : {}),
						},
					},
					{ connects: { member: '#message', set: channelId } },
					fact('text', input.body ?? ''),
					...(input.data === undefined ? [] : [fact(words.data, JSON.stringify(input.data))]),
					...(input.refs?.length ? [fact(words.refs, JSON.stringify(input.refs))] : []),
					...tags.filter((tag) => tag !== HANDLED_TAG).map((tag) => fact(words.tag, tag)),
					...(owner ? [{ connects: { subject: '#message', field: 'dealt with', value: owner } }] : []),
					...awaits.map((value) => ({ connects: { subject: '#message', field: 'awaits', value } })),
					...mentions.map((value) => ({ connects: { subject: '#message', field: 'mentions', value } })),
					...answered.map((wait) => dealtWith(wait.id, author)),
					...(handle ? aliasDatums(handle, '#message', 'h') : []),
				],
			})
			return { appended: true, entry: await this.#toEntry(await this.#requireMessage(keys.message as Id)) }
		} catch (error) {
			if (!isRefusal(error, 'already-there')) throw error
			const existing = handle ? await this.#byHandle(handle) : undefined
			if (existing) return { appended: true, entry: await this.#retried(existing, channelId, input) }
			const found = [...(error.found ?? [])].sort(byOrder)[0]
			return { appended: false, entry: await this.#toEntry(await this.#requireMessage(found as Id)) }
		}
	}

	/** The entry a key names, when the write sent again says the same. */
	async #retried(id: Id, channelId: Id, input: AppendInput): Promise<Entry> {
		const message = await this.#requireMessage(id)
		const entry = await this.#toEntry(message)
		if (entry.deleted) return entry
		// Compared with what was written at first; tags added since do not count.
		const atFirst = message.tags.filter((t) => t.recording.id === message.recording).map((t) => String(t.content))
		const given = normalizeTags(input.tags).filter((tag) => tag !== HANDLED_TAG)
		const parent = input.parent ? (await this.#requireMessage(input.parent)).id : undefined
		const checks: [string, unknown, unknown][] = [
			['channel', message.channel, channelId],
			['author', entry.author, input.author],
			['type', entry.type, input.type],
			['parent', message.parent, parent],
			// An edited entry no longer holds what was first written.
			['body', entry.edited ? (input.body ?? '') : entry.body, input.body ?? ''],
			['data', entry.data, input.data],
			['tags', atFirst.sort(), given],
			['refs', entry.refs, input.refs ?? []],
			['awaits', [...(entry.awaits ?? [])].sort(), [...new Set(input.awaits ?? [])].sort()],
			['mentions', [...(entry.mentions ?? [])].sort(), [...new Set(input.mentions ?? [])].sort()],
		]
		const field = checks.find(([, stored, given]) => !isDeepStrictEqual(stored, given))?.[0]
		if (field) {
			throw new CynapseError(`the key "${input.key}" is already used by ${entry.id}, which differs in ${field}`, {
				code: 'id_conflict',
			})
		}
		return entry
	}

	async entry(entryId: string): Promise<Entry | undefined> {
		const message = await this.#findMessage(entryId)
		return message ? this.#toEntry(message) : undefined
	}

	/** Reads a page at a time from where the query starts, and stops when `limit` is met. */
	async entries(ref: string, query: EntryQuery = {}): Promise<Entry[]> {
		const id = await this.#requireChannelId(ref)
		const { words } = await this.#net.boot()
		let filter: ViewFilter = query
		if (query.view) {
			const view = (await this.views(id)).find((v) => v.name === query.view)
			if (!view) throw new CynapseError(`no view named "${query.view}" on channel ${ref}`, { code: 'not_found' })
			filter = mergeFilters(view.filter, query)
		}
		const record = await this.#requireRecord(id)
		const root = query.root ? (await this.#requireMessage(query.root)).id : undefined
		const reader = query.unreadFor ? await this.#author(query.unreadFor) : undefined
		const summary = query.fromSummary ? await this.#latestSummary(id) : undefined

		// Where to start: the latest of what was asked for. All of these leave themselves out.
		const starts = [
			query.after === undefined ? undefined : (await this.#requireMessage(query.after)).id,
			reader ? record.cursors.get(reader) : undefined,
		].filter((start): start is Id => start !== undefined)
		let after = starts.sort(byOrder).at(-1)

		const wanted = (e: Entry) =>
			(query.includeDeleted || !e.deleted) &&
			matches(e, filter) &&
			(!query.unreadFor || e.author !== query.unreadFor) &&
			(!root || e.id === root || e.root === root)
		const limit = query.limit ?? Number.POSITIVE_INFINITY
		const found: Entry[] = []
		// The summary itself comes first, unless the query starts past it.
		if (summary && (!after || byOrder(summary.id, after) > 0)) {
			const entry = await this.#toEntry(summary, record.handle)
			if (wanted(entry)) found.push(entry)
			after = summary.id
		}
		let from: string | undefined
		while (found.length < limit) {
			const { sets } = await this.#net.ask({
				do: 'members',
				set: id,
				fields: this.#messageFields(words),
				...(after ? { after } : {}),
				...(query.includeDeleted ? {} : { without: [{ role: words.retracted }] }),
				part: { most: Math.min(PAGE, Math.max(limit, 20)), ...(from ? { from } : {}) },
				asked: ASKED,
			})
			const part = sets[0]
			for (const member of part?.members ?? []) {
				const message = this.#toMessage(member, byField(member.state ?? []), member.recording, words)
				const entry = await this.#toEntry(message, record.handle)
				if (wanted(entry)) found.push(entry)
				if (found.length === limit) break
			}
			if (!part?.more || !part.next) break
			from = part.next
		}
		return query.metaOnly ? found.map(headerOf) : found
	}

	/** The newest `cynapse.summary` of a channel that still says something. */
	async #latestSummary(channelId: Id): Promise<Message | undefined> {
		const { words } = await this.#net.boot()
		const { answers } = await this.#net.ask({
			do: 'connecting',
			connects: [
				{ to: channelId, role: words.channel },
				{ to: await this.#type('cynapse.summary'), role: words['entry type'] },
			],
			without: [{ role: words.retracted }],
			part: { from: 'last', most: 1 },
			asked: ASKED,
		})
		const found = answers[0]?.datums.at(-1)
		const message = found ? await this.#requireMessage(found.id) : undefined
		return message && !message.erased ? message : undefined
	}

	async search(query: SearchQuery = {}): Promise<Entry[]> {
		const ids = query.channels?.length
			? await Promise.all(query.channels.map((ref) => this.#requireChannelId(ref)))
			: (await this.#records()).map((r) => r.id)
		const all = (await Promise.all(ids.map((id) => this.#messages(id)))).flat().sort((a, b) => byOrder(a.id, b.id))
		let entries = (await this.#toEntries(all)).filter((e) => !e.deleted && matches(e, query))
		if (query.limit) entries = entries.slice(0, query.limit)
		return query.metaOnly ? entries.map(headerOf) : entries
	}

	/**
	 * Retraction replaces the words with one fixed value, so it hides them whatever was edited
	 * before, and withdrawing the replacement undoes it (ADR-0015).
	 */
	async retractEntry(entryId: string, author: string): Promise<Entry> {
		const { words } = await this.#net.boot()
		const by = await this.#author(author)
		// An edit can get in between the read and the write. The words it wrote are retracted then.
		for (let attempt = 1; ; attempt++) {
			const message = await this.#requireMessage(entryId)
			if (message.erased || isRetraction(message.text)) return this.#toEntry(message)
			const text = message.text as Fact
			try {
				await this.#net.ask({
					do: 'capture',
					// No permission check: no caller can be verified, so DNA's record of who did it is the record.
					by,
					unless: [replaced(text.id)],
					datums: [
						{ content: REMOVED, connects: { replaces: text.id, subject: message.id, field: 'text' } },
						{ connects: { [words.retracted]: message.id } },
						// It would otherwise go on waiting in someone's inbox.
						...message.awaits.map((wait) => ({ connects: { withdraws: wait.id } })),
						// A retracted answer answers nothing, so the wait it ended starts again.
						...(await this.#waitsEndedBy(message)).map((fact) => ({ connects: { withdraws: fact } })),
					],
				})
				return this.#toEntry(await this.#requireMessage(entryId))
			} catch (error) {
				if (!isRefusal(error, 'already-there') || attempt === 3) throw error
			}
		}
	}

	async editEntry(entryId: string, change: { body: string }, author: string): Promise<Entry> {
		const message = await this.#requireLive(entryId, 'edited')
		const text = message.text as Fact
		if (text.content === change.body) return this.#toEntry(message)
		if (change.body === REMOVED) {
			throw new CynapseError(`the body ${REMOVED} marks a retraction; retract the entry instead`, {
				code: 'invalid_input',
			})
		}
		try {
			await this.#net.ask({
				do: 'capture',
				by: await this.#author(author),
				unless: [replaced(text.id)],
				datums: [{ content: change.body, connects: { replaces: text.id, subject: message.id, field: 'text' } }],
			})
		} catch (error) {
			if (!isRefusal(error, 'already-there')) throw error
			await this.#requireLive(entryId, 'edited')
			throw new CynapseError(`${message.id} was edited by someone else; read it and edit again`, {
				code: 'edit_conflict',
			})
		}
		return this.#toEntry(await this.#requireMessage(entryId))
	}

	/** The `dealt with` facts that writing this message captured about the waits it answered. */
	async #waitsEndedBy(message: Message): Promise<Id[]> {
		if (!message.parent) return []
		const parent = await this.#requireMessage(message.parent)
		const ended: Id[] = []
		for (const wait of parent.awaits.filter((w) => w.connects.value?.[0] === message.author)) {
			const dealt = (await this.#connecting(wait.id, 'subject')) as (Datum & { recording: { id: Id } | null })[]
			ended.push(...dealt.filter((fact) => fact.recording?.id === message.recording).map((fact) => fact.id))
		}
		return ended
	}

	async restoreEntry(entryId: string, author: string): Promise<Entry> {
		const message = await this.#requireMessage(entryId)
		if (message.erased)
			throw new CynapseError(`${message.id} was erased, so it cannot be restored`, { code: 'deleted' })
		if (!isRetraction(message.text)) return this.#toEntry(message)
		// What the retraction captured together is withdrawn together: the replacement, its mark,
		// and the withdrawal of each wait, which brings the wait back.
		const { datums } = await this.#net.ask({ do: 'get', ids: [(message.text as Fact).recording.id] })
		await this.#net.ask({
			do: 'capture',
			by: await this.#author(author),
			datums: (datums[0]?.connects.recorded ?? []).map((id) => ({ connects: { withdraws: id } })),
		})
		return this.#toEntry(await this.#requireMessage(entryId))
	}

	async eraseEntry(entryId: string, author: string): Promise<EraseResult> {
		const message = await this.#requireMessage(entryId)
		return this.#erase(message, author)
	}

	async #erase(message: Message, author: string): Promise<EraseResult> {
		const { words, self } = await this.#net.boot()
		// The mark says the entry says nothing now, so reads and conditions pass it by.
		await this.#net.ask({
			do: 'capture',
			by: await this.#author(author),
			datums: [{ connects: { [words.retracted]: message.id } }],
		})
		const answer = await this.#net.ask({
			do: 'erase',
			datums: [message.id],
			fields: ['text', words.data, words.refs, words.tag, 'mentions'],
			// cynapse erases in its own name, and the record names who asked.
			by: self,
			why: await this.#author(author),
			instance: 'cynapse',
		})
		return {
			entry: await this.#toEntry(await this.#requireMessage(message.id)),
			left: answer.left,
			moreLeft: answer.more_left,
			copies: answer.copies,
			copiedFromAnother: answer.copied_from_another,
		}
	}

	async addTags(entryId: string, tags: string[], author: string): Promise<Entry> {
		return this.#label(entryId, normalizeTags(tags), [], author)
	}

	async removeTags(entryId: string, tags: string[], author: string): Promise<Entry> {
		return this.#label(entryId, [], normalizeTags(tags), author)
	}

	async #label(entryId: string, add: string[], remove: string[], author: string): Promise<Entry> {
		const message = await this.#requireLive(entryId, 'tagged')
		const by = await this.#author(author)
		const { words } = await this.#net.boot()
		const owner = [...add, ...remove].includes(HANDLED_TAG) ? await this.#guardHandled(message.channel, by) : undefined
		const current = (await this.#toEntry(message)).tags
		const datums: NewDatum[] = add
			.filter((tag) => !current.includes(tag))
			.map(
				(tag): NewDatum =>
					tag === HANDLED_TAG
						? { connects: { subject: message.id, field: 'dealt with', value: owner as Id } }
						: { content: tag, connects: { subject: message.id, field: words.tag } },
			)
		// The owner handling a message also ends the waits it has on them.
		const waits = message.awaits.filter((wait) => wait.connects.value?.[0] === owner)
		if (add.includes(HANDLED_TAG) && !current.includes(HANDLED_TAG)) {
			datums.push(...waits.map((wait) => dealtWith(wait.id, owner as Id)))
		}
		for (const tag of remove) {
			const facts = tag === HANDLED_TAG ? message.dealtWith : message.tags.filter((t) => t.content === tag)
			datums.push(...facts.map((fact) => ({ connects: { withdraws: fact.id } })))
			if (tag !== HANDLED_TAG) continue
			// What handling captured goes with it; a wait that an answer ended stays ended.
			const handling = new Set(message.dealtWith.map((fact) => fact.recording.id))
			for (const wait of waits) {
				const dealt = (await this.#connecting(wait.id, 'subject')) as (Datum & { recording: { id: Id } | null })[]
				for (const fact of dealt) {
					if (handling.has(fact.recording?.id as Id)) datums.push({ connects: { withdraws: fact.id } })
				}
			}
		}
		if (datums.length) await this.#net.ask({ do: 'capture', by, datums })
		return this.#toEntry(await this.#requireMessage(entryId))
	}

	/**
	 * Handled is defined on address channels only, and only their owner may set or clear it,
	 * so an observer or sender can never take a message out of the owner's unhandled set
	 * (ADR-0013, needs 5 and 6). Returns the owner.
	 */
	async #guardHandled(channelId: Id, author: Id): Promise<Id> {
		const record = await this.#requireRecord(channelId)
		if (record.info.kind !== 'address') {
			throw new CynapseError(`${HANDLED_TAG} is defined on address channels only; this is a work channel`, {
				code: 'not_address',
			})
		}
		if (record.owner !== author) {
			const owner = await this.#name(record.owner as Id)
			throw new CynapseError(`only the channel's owner, ${owner}, may add or remove ${HANDLED_TAG}`, {
				code: 'not_owner',
			})
		}
		return record.owner
	}

	// ── read state ──────────────────────────────────────────────────────────────

	async markRead(ref: string, participant: string, entryId?: string): Promise<Member> {
		const id = await this.#requireChannelId(ref)
		const reader = await this.#author(participant)
		const record = await this.#requireRecord(id)
		const target = entryId ? (await this.#requireMessage(entryId)).id : (await this.#newest(id))?.id
		let cursor = record.cursors.get(reader)
		// A cursor only moves forward; re-reading old entries must not mark newer ones unread.
		if (target && (!cursor || byOrder(target, cursor) > 0)) {
			const mine = (record.facts.get('read to') ?? []).filter((f) => f.source === reader)
			await this.#net.ask({
				do: 'capture',
				by: reader,
				datums: [{ connects: { subject: id, field: 'read to', value: target, ...follows(mine) } }],
			})
			cursor = target
		}
		const role = record.members.find((m) => m.participant === reader)?.role
		return { participant, role: role ?? 'reader', ...(cursor ? { cursor } : {}) }
	}

	/**
	 * Unread entries in the channels the participant is a member of, plus what they follow
	 * elsewhere: each message names its followers, so that is one question.
	 */
	async unread(participant: string): Promise<UnreadCount[]> {
		const reader = await this.#author(participant)
		const records = await this.#records()
		const counts: UnreadCount[] = []
		const member = new Set<Id>()
		for (const record of records) {
			if (!record.members.some((m) => m.participant === reader)) continue
			member.add(record.id)
			const count = await this.#countUnread(record.id, record.cursors.get(reader), reader)
			if (count.count) counts.push({ channelId: record.id, handle: record.handle, ...count })
		}

		const { words } = await this.#net.boot()
		const elsewhere = new Map<Id, number>()
		for (const message of await this.#connecting(reader, words.follower, [{ role: words.retracted }])) {
			const channel = message.connects[words.channel]?.[0] as Id
			if (member.has(channel) || message.gone === 'erased') continue
			const cursor = records.find((r) => r.id === channel)?.cursors.get(reader)
			if (cursor && byOrder(message.id, cursor) <= 0) continue
			elsewhere.set(channel, (elsewhere.get(channel) ?? 0) + 1)
		}
		for (const [channelId, count] of elsewhere) {
			const handle = records.find((r) => r.id === channelId)?.handle ?? channelId
			counts.push({
				channelId,
				handle,
				count: Math.min(count, UNREAD_CAP),
				...(count > UNREAD_CAP ? { more: true } : {}),
			})
		}
		return counts.sort((a, b) => compare(a.handle, b.handle))
	}

	/** DNA has no count, so this reads the unread a page at a time, and stops at a cap. */
	async #countUnread(channelId: Id, cursor: Id | undefined, reader: Id): Promise<{ count: number; more?: boolean }> {
		let count = 0
		let from: string | undefined
		for (;;) {
			const { sets } = await this.#net.ask({
				do: 'members',
				set: channelId,
				fields: ['text'],
				...(cursor ? { after: cursor } : {}),
				without: [{ role: 'recorded', connects: [{ role: 'by', to: reader }] }],
				part: { most: UNREAD_CAP, ...(from ? { from } : {}) },
				asked: ASKED,
			})
			const part = sets[0]
			count += (part?.members ?? []).filter(
				(m) => m.gone !== 'erased' && !isRetraction(newest(m.state?.[0]?.facts)),
			).length
			if (count > UNREAD_CAP || (count === UNREAD_CAP && part?.more)) return { count: UNREAD_CAP, more: true }
			if (!part?.more || !part.next) return { count }
			from = part.next
		}
	}

	async awaiting(participant: string): Promise<Entry[]> {
		const reader = await this.#author(participant)
		const { answers } = await this.#net.ask({
			do: 'connecting',
			connects: [
				{ to: reader, role: 'value' },
				{ to: 'awaits', role: 'field' },
			],
			// A wait ends once the one it waits for has dealt with it.
			without: [{ role: 'subject', connects: [{ role: 'field', to: 'dealt with' }] }],
			part: { most: PAGE },
			asked: ASKED,
		})
		const ids = [...new Set((answers[0]?.datums ?? []).map((wait) => wait.connects.subject?.[0] as Id))]
		const messages = await Promise.all(ids.sort(byOrder).map((id) => this.#requireMessage(id)))
		const waiting = messages.filter((m) => !m.erased)
		return this.#toEntries(waiting)
	}

	async wait(entryId: string, options: WaitOptions): Promise<Entry> {
		const target = await this.#requireMessage(entryId)
		const waiter = await this.#author(options.as)
		const { words } = await this.#net.boot()
		const thread = target.thread ?? target.id
		const deadline = Date.now() + options.timeoutMs
		// Settled before the first look, so nothing recorded in between is missed.
		let { point } = await this.#net.ask({ do: 'changes', after: 'now' })
		for (;;) {
			for (const reply of (await this.#connecting(thread, words.thread)).sort((a, b) => byOrder(a.id, b.id))) {
				if (byOrder(reply.id, target.id) <= 0 || reply.connects[words.author]?.[0] === waiter) continue
				const message = await this.#requireMessage(reply.id)
				if (!message.erased && !isRetraction(message.text)) return this.#toEntry(message)
			}
			const remaining = deadline - Date.now()
			if (remaining <= 0) {
				throw new CynapseError(`no reply to ${target.id} within ${options.timeoutMs / 1000}s`, {
					exitCode: EXIT_TIMEOUT,
					code: 'timeout',
				})
			}
			;({ point } = await this.#net.ask(
				{ do: 'changes', after: point, most: 1 },
				{ wait: Math.min(60_000, remaining) },
			))
		}
	}

	async changes(since?: string): Promise<Changes> {
		await this.#net.boot()
		if (since === undefined) {
			const { last } = await this.#net.ask({ do: 'about' })
			const channels = await Promise.all(
				(await this.#records()).map(async (record) => this.#change(record, (await this.#newest(record.id))?.id)),
			)
			return { token: writeToken((last as { id: Id }).id), channels: channels.sort(byHandle) }
		}
		const { changed, point } = await this.#changedSince(readToken(since))
		const records = (await this.#records()).filter((r) => changed.has(r.id))
		const channels = await Promise.all(
			records.map(async (record) => this.#change(record, (await this.#newest(record.id))?.id)),
		)
		return { token: writeToken(point), channels: channels.sort(byHandle) }
	}

	#change(record: ChannelRecord, last: Id | undefined) {
		return { channelId: record.id, handle: record.handle, ...(last ? { last } : {}) }
	}

	/** The channels that a write after `point` touched. Reading is not a change, so a cursor is not one. */
	async #changedSince(point: Id): Promise<{ changed: Set<Id>; point: Id }> {
		const { words } = await this.#net.boot()
		const datums: Datum[] = []
		let after = point
		for (;;) {
			let told: { changes: { datums: Datum[]; gone: Id[] }[]; point: Id | 'beginning' }
			try {
				told = await this.#net.ask({ do: 'changes', after, most: PAGE })
			} catch (error) {
				if (isRefusal(error, 'another-store')) {
					throw new CynapseError(
						'the change token was issued by another store; call changes without --since to start over',
						{ code: 'foreign_token' },
					)
				}
				if (isRefusal(error, 'not-an-identity') || isRefusal(error, 'no-datum')) throw invalidToken(point)
				throw error
			}
			if (!told.changes.length) break
			for (const change of told.changes) {
				datums.push(...change.datums)
				if (change.gone.length) datums.push(...(await this.#get(change.gone)))
			}
			after = told.point as Id
		}

		const changed = new Set<Id>()
		// What each touched datum is about: a channel, or a message in one.
		const about: Id[] = []
		const withdrawn: Id[] = []
		const take = (datum: Datum) => {
			const { connects } = datum
			const channel = connects[words.channel]?.[0]
			if (channel) changed.add(channel)
			else if (connects.subject) {
				if (connects.field?.[0] !== 'read to') about.push(connects.subject[0] as Id)
			} else if (connects.set?.[0] === words.channels) changed.add(connects.member?.[0] as Id)
			else if (connects.withdraws) withdrawn.push(...connects.withdraws)
		}
		datums.forEach(take)
		if (withdrawn.length) (await this.#get(withdrawn.splice(0))).forEach(take)
		if (about.length) {
			for (const datum of await this.#get([...new Set(about)])) {
				changed.add(datum.connects[words.channel]?.[0] ?? datum.id)
			}
		}
		return { changed, point: after }
	}

	// ── state records ───────────────────────────────────────────────────────────

	async setState(ref: string, input: SetStateInput, author: string): Promise<StateRecord> {
		const id = await this.#requireChannelId(ref)
		if (input.type === 'lifecycle') {
			throw new CynapseError('lifecycle is set with setLifecycle, not setState', { code: 'invalid_input' })
		}
		const { words } = await this.#net.boot()
		const record = {
			key: input.key,
			type: input.type,
			status: input.status,
			...(input.participant ? { participant: input.participant } : {}),
			...(input.entryId ? { entryId: (await this.#requireMessage(input.entryId)).id } : {}),
			...(input.value === undefined ? {} : { value: input.value }),
		}
		const { at } = await this.#net.ask({
			do: 'capture',
			by: await this.#author(author),
			datums: [{ content: JSON.stringify(record), connects: { subject: id, field: words.state } }],
		})
		return { channelId: id, ...record, updatedAt: at }
	}

	async states(query: StateQuery = {}): Promise<StateRecord[]> {
		const { words } = await this.#net.boot()
		const records = query.channel
			? [await this.#requireRecord(await this.#requireChannelId(query.channel))]
			: await this.#records()
		return records
			.flatMap((record) =>
				latestBy(
					[...(record.facts.get(words.state) ?? [])]
						.sort((a, b) => byOrder(a.id, b.id))
						.map((fact) => ({
							channelId: record.id,
							...parse<Omit<StateRecord, 'channelId' | 'updatedAt'> & { status: StateStatus }>(fact.content),
							updatedAt: fact.recording.at,
						})),
					(state) => state.key,
				),
			)
			.filter((s) => !query.type || s.type === query.type)
			.filter((s) => !query.status || s.status === query.status)
			.filter((s) => !query.participant || s.participant === query.participant)
			.sort((a, b) => compare(a.updatedAt, b.updatedAt) || compare(a.key, b.key))
	}

	// ── channels, from facts ────────────────────────────────────────────────────

	async #records(): Promise<ChannelRecord[]> {
		const { words } = await this.#net.boot()
		const fields = [
			words.info,
			words.handle,
			words.owner,
			words.lifecycle,
			words.alias,
			words['subject key'],
			words.member,
			words.ref,
			words.pin,
			words.view,
			words.state,
			'read to',
		]
		const members = await this.#members(words.channels, fields)
		return members.map((m) => this.#toRecord(m.id, m.recording?.at ?? '', m.state ?? [], words))
	}

	async #record(id: Id): Promise<ChannelRecord | undefined> {
		const { words } = await this.#net.boot()
		const { state } = await this.#net.ask({ do: 'state', thing: id, asked: ASKED })
		const info = state.find((s) => s.field === words.info)?.facts?.[0]
		return info ? this.#toRecord(id, info.recording.at, state, words) : undefined
	}

	async #requireRecord(id: Id): Promise<ChannelRecord> {
		const record = await this.#record(id)
		if (!record) throw new CynapseError(`no channel found for "${id}"`, { code: 'not_found' })
		return record
	}

	#toRecord(id: Id, createdAt: string, state: FieldState[], words: Words): ChannelRecord {
		const facts = byField(state)
		const all = (field: Id) => [...(facts.get(field) ?? [])].sort((a, b) => byOrder(a.id, b.id))
		const one = (field: Id) => newest(facts.get(field))
		const members = new Map<Id, string>()
		for (const fact of all(words.member)) members.set(fact.connects.value?.[0] as Id, String(fact.content))
		const cursors = new Map<Id, Id>()
		for (const fact of all('read to')) cursors.set(fact.source, fact.connects.value?.[0] as Id)
		const handle = String(one(words.handle)?.content)
		return {
			id,
			info: parse<ChannelInfo>(one(words.info)?.content),
			handle,
			owner: one(words.owner)?.connects.value?.[0],
			lifecycle: String(one(words.lifecycle)?.content),
			aliases: [...new Set(all(words.alias).map((f) => String(f.content)))].filter((a) => a !== handle).sort(),
			subjects: all(words['subject key']).map((f) => parse<SubjectId>(f.content)),
			members: [...members].map(([participant, role]) => ({ participant, role })),
			refs: [...new Set(all(words.ref).map((f) => String(f.content)))],
			pinned: all(words.pin).map((f) => f.connects.value?.[0] as Id),
			cursors,
			createdAt,
			facts,
		}
	}

	async #channel(id: Id, as?: string): Promise<Channel> {
		return this.#toChannel(await this.#requireRecord(id), as)
	}

	/**
	 * A channel with its counts. None of them needs more than a page of its messages, and a
	 * channel just created has none.
	 */
	async #toChannel(record: ChannelRecord, as?: string, created = false): Promise<Channel> {
		const reader = as === undefined ? undefined : await this.#author(as)
		const { words } = await this.#net.boot()
		let entries = 0
		let more = false
		let last: DnaMember | undefined
		let unread: number | undefined
		if (!created) {
			const { sets } = await this.#net.ask({
				do: 'members',
				set: record.id,
				without: [{ role: words.retracted }],
				part: { most: UNREAD_CAP },
				asked: ASKED,
			})
			entries = (sets[0]?.members ?? []).filter((m) => m.gone !== 'erased').length
			more = sets[0]?.more === true
			last = await this.#newest(record.id)
		}
		if (reader) {
			unread = created ? 0 : (await this.#countUnread(record.id, record.cursors.get(reader), reader)).count
		}
		const pinned: Id[] = []
		for (const id of record.pinned) {
			const message = await this.#findMessage(id)
			if (message && !message.erased && !isRetraction(message.text)) pinned.push(id)
		}
		const { info } = record
		const members = await Promise.all(
			record.members.map(async ({ participant, role }) => {
				const cursor = record.cursors.get(participant)
				return { participant: await this.#name(participant), role, ...(cursor ? { cursor } : {}) }
			}),
		)
		return {
			id: record.id,
			handle: record.handle,
			kind: info.kind,
			...(record.owner ? { owner: await this.#name(record.owner) } : {}),
			subjects: record.subjects,
			aliases: record.aliases,
			type: info.type,
			title: info.title,
			...(info.purpose ? { purpose: info.purpose } : {}),
			...(info.anchor ? { anchor: info.anchor } : {}),
			members,
			refs: record.refs,
			traits: info.traits,
			lifecycle: record.lifecycle,
			pinned,
			conventions: info.conventions,
			stats: {
				entries,
				...(more ? { more } : {}),
				...(last ? { last: last.id, lastAt: last.recording?.at ?? '' } : {}),
				...(unread === undefined ? {} : { unread }),
			},
			createdAt: record.createdAt,
		}
	}

	async #findChannelId(ref: string): Promise<Id | undefined> {
		if (isDnaId(ref) && (await this.#record(ref).catch(noDatum))) return ref
		return this.#byHandle(`channel:${ref}`)
	}

	async #requireChannelId(ref: string): Promise<Id> {
		const id = await this.#findChannelId(ref)
		if (!id) throw new CynapseError(`no channel found for "${ref}"`, { code: 'not_found' })
		return id
	}

	async #member(channelId: Id, participant: Id, role: string, by: Id): Promise<void> {
		const { words } = await this.#net.boot()
		await this.#net.ask({
			do: 'capture',
			by,
			datums: [{ content: role, connects: { subject: channelId, field: words.member, value: participant } }],
		})
	}

	// ── messages ────────────────────────────────────────────────────────────────

	#messageFields(words: Words): Id[] {
		return ['text', words.data, words.refs, words.tag, 'dealt with', 'awaits', 'mentions']
	}

	async #messages(channelId: Id): Promise<Message[]> {
		const { words } = await this.#net.boot()
		const members = await this.#members(channelId, this.#messageFields(words))
		return members.map((m) => this.#toMessage(m, byField(m.state ?? []), m.recording, words))
	}

	async #newest(channelId: Id): Promise<DnaMember | undefined> {
		const { sets } = await this.#net.ask({
			do: 'members',
			set: channelId,
			part: { from: 'last', most: 1 },
			asked: ASKED,
		})
		return sets[0]?.members.at(-1)
	}

	async #findMessage(id: string): Promise<Message | undefined> {
		if (!isDnaId(id)) return undefined
		const { words } = await this.#net.boot()
		const datum = (await this.#get([id]).catch(noDatum))?.[0] as
			| (Datum & { recording: { id: Id; at: string } | null })
			| undefined
		if (!datum?.connects[words.channel]) return undefined
		const { state } = await this.#net.ask({ do: 'state', thing: datum.id, asked: ASKED })
		return this.#toMessage(datum, byField(state), datum.recording, words)
	}

	async #requireMessage(id: string): Promise<Message> {
		const message = await this.#findMessage(id)
		if (!message) throw new CynapseError(`no entry found for "${id}"`, { code: 'not_found' })
		return message
	}

	async #requireLive(id: string, act: string): Promise<Message> {
		const message = await this.#requireMessage(id)
		if (message.erased || isRetraction(message.text)) {
			throw new CynapseError(`${message.id} was deleted, so it cannot be ${act}`, { code: 'deleted' })
		}
		return message
	}

	#toMessage(datum: Datum, facts: Map<Id, Fact[]>, recording: { id: Id; at: string } | null, words: Words): Message {
		const { connects } = datum
		return {
			id: datum.id,
			channel: connects[words.channel]?.[0] as Id,
			type: connects[words['entry type']]?.[0] as Id,
			author: connects[words.author]?.[0] as Id,
			parent: connects.answers?.[0],
			thread: connects[words.thread]?.[0],
			createdAt: recording?.at ?? '',
			recording: recording?.id ?? '',
			text: newest(facts.get('text')),
			erased: datum.gone === 'erased',
			data: newest(facts.get(words.data)),
			refs: newest(facts.get(words.refs)),
			tags: facts.get(words.tag) ?? [],
			dealtWith: facts.get('dealt with') ?? [],
			awaits: facts.get('awaits') ?? [],
			mentions: facts.get('mentions') ?? [],
			followers: connects[words.follower] ?? [],
		}
	}

	async #toEntries(messages: Message[]): Promise<Entry[]> {
		const channels = new Map<Id, string>()
		if (messages.length) for (const r of await this.#records()) channels.set(r.id, r.handle)
		const entries: Entry[] = []
		for (const message of messages) entries.push(await this.#toEntry(message, channels.get(message.channel)))
		return entries
	}

	async #toEntry(message: Message, handle?: string): Promise<Entry> {
		const retracted = isRetraction(message.text)
		const hidden = message.erased || retracted
		const tags = hidden ? [] : message.tags.map((t) => String(t.content))
		if (!hidden && message.dealtWith.length) tags.push(HANDLED_TAG)
		const awaits = hidden ? [] : await Promise.all(message.awaits.map((a) => this.#name(a.connects.value?.[0] as Id)))
		const mentions = hidden
			? []
			: await Promise.all(message.mentions.map((m) => this.#name(m.connects.value?.[0] as Id)))
		const text = message.text
		const edited =
			!hidden && text?.connects.replaces
				? { at: text.recording.at, by: await this.#name(text.recording.by) }
				: undefined
		let deleted: Entry['deleted']
		if (message.erased) deleted = { erased: true, ...(await this.#erasure(message.id)) }
		else if (retracted) {
			const text = message.text as Fact
			deleted = { at: text.recording.at, by: await this.#name(text.recording.by) }
		}
		return {
			id: message.id,
			channelId: message.channel,
			channel: handle ?? (await this.#requireRecord(message.channel)).handle,
			author: await this.#name(message.author),
			type: await this.#typeName(message.type),
			tags: [...new Set(tags)].sort(),
			...(message.parent ? { parent: message.parent, root: message.thread } : {}),
			refs: !hidden && message.refs ? parse<string[]>(message.refs.content) : [],
			body: hidden ? '' : String(message.text?.content ?? ''),
			...(!hidden && message.data ? { data: parse<Record<string, unknown>>(message.data.content) } : {}),
			...(awaits.length ? { awaits } : {}),
			...(mentions.length ? { mentions } : {}),
			createdAt: message.createdAt,
			...(edited ? { edited } : {}),
			...(deleted ? { deleted } : {}),
		}
	}

	/** Who asked for an erasure and when, from DNA's record of it. */
	async #erasure(id: Id): Promise<{ at?: string; by?: string }> {
		const [record] = await this.#connecting(id, 'erased')
		const recording = (record as { recording?: { at: string; why: Id | null } } | undefined)?.recording
		return recording ? { at: recording.at, ...(recording.why ? { by: await this.#name(recording.why) } : {}) } : {}
	}

	// ── participants and types ──────────────────────────────────────────────────

	async #loadParticipants(): Promise<KnownParticipant[]> {
		const { words } = await this.#net.boot()
		const members = await this.#members(words.participants, [words.info, 'name', words.status])
		const all = members.map((m) => this.#toParticipant(m.id, byField(m.state ?? []), words))
		this.#participants = new Map(all.map((p) => [p.datum, p]))
		return all
	}

	#toParticipant(datum: Id, facts: Map<Id, Fact[]>, words: Words): KnownParticipant {
		const info = parse<ParticipantInfo>(newest(facts.get(words.info))?.content)
		const id = info.ref ?? datum
		return {
			datum,
			id,
			kind: info.kind,
			name: String(newest(facts.get('name'))?.content),
			status: String(newest(facts.get(words.status))?.content) as ParticipantStatus,
			...(info.key ? { key: info.key } : {}),
			...(info.registeredBy ? { registeredBy: info.registeredBy === 'self' ? id : info.registeredBy } : {}),
		}
	}

	#publicParticipant({ datum: _datum, ...participant }: KnownParticipant): Participant {
		return participant
	}

	async #requireParticipantDatum(datum: Id): Promise<KnownParticipant> {
		if (!this.#participants.has(datum)) await this.#loadParticipants()
		const participant = this.#participants.get(datum)
		if (!participant) throw new CynapseError(`no participant found for "${datum}"`, { code: 'not_found' })
		return participant
	}

	async #findParticipant(id: string): Promise<KnownParticipant | undefined> {
		const datum = isDnaId(id) ? id : await this.#byHandle(`participant:${id}`)
		if (!datum) return undefined
		if (!this.#participants.has(datum)) await this.#loadParticipants()
		return this.#participants.get(datum)
	}

	async #requireParticipant(id: string): Promise<KnownParticipant> {
		const participant = await this.#findParticipant(id)
		if (!participant) throw new CynapseError(`no participant found for "${id}"`, { code: 'not_found' })
		return participant
	}

	/** The datum that captures in this participant's name, adding an agent the store does not know. */
	async #author(id: string): Promise<Id> {
		if (!id) throw new CynapseError('a participant needs an id', { code: 'invalid_input' })
		const known = await this.#findParticipant(id)
		return known ? known.datum : this.#ensureParticipant(id, 'agent', id)
	}

	async #ensureParticipant(ref: string, kind: ParticipantKind, name: string): Promise<Id> {
		const { self } = await this.#net.boot()
		return this.#createParticipant({ ref, kind }, name, `participant:${ref}`, self)
	}

	async #createParticipant(info: ParticipantInfo, name: string, handle: string, by: Id): Promise<Id> {
		const { words } = await this.#net.boot()
		const fact = (field: Id, content: string): NewDatum => ({ content, connects: { subject: '#who', field } })
		try {
			const { keys } = await this.#net.ask({
				do: 'capture',
				by,
				unless: [{ do: 'handle', handle, asked: ASKED }],
				datums: [
					{ key: 'who' },
					{ connects: { member: '#who', set: words.participants } },
					fact(words.info, JSON.stringify(info)),
					fact('name', name),
					fact(words.status, 'active'),
					...aliasDatums(handle, '#who', 'h'),
				],
			})
			return keys.who as Id
		} catch (error) {
			if (!isRefusal(error, 'already-there')) throw error
			return (await this.#byHandle(handle)) as Id
		}
	}

	async #name(datum: Id): Promise<string> {
		return (await this.#requireParticipantDatum(datum)).id
	}

	/** The address channel; a participant that was never registered has none. */
	async #requireAddress(participant: Participant, act: string): Promise<Id> {
		const channelId = await this.#byHandle(channelKey(addressOf(participant.id)))
		if (!channelId) {
			throw new CynapseError(
				`participant ${participant.id} was never registered, so it has no address channel; register it before it can be ${act}`,
				{ code: 'invalid_input' },
			)
		}
		return channelId
	}

	/**
	 * A handle for a participant's address channel: its name made into a valid handle, with
	 * the end of its id appended when another channel already holds that handle.
	 */
	async #addressHandle(name: string, id: string, channelId?: Id): Promise<string> {
		const base = handleOf(name) || 'participant'
		const holder = await this.#byHandle(`channel:${base}`)
		if (!isDnaId(base) && (!holder || holder === channelId)) return base
		return `${base}-${id.split('/').at(-1)}`
	}

	async #type(type: string): Promise<Id> {
		const handle = `type:${type}`
		let id = await this.#byHandle(handle)
		if (!id) {
			const { self } = await this.#net.boot()
			try {
				const { keys } = await this.#net.ask({
					do: 'capture',
					by: self,
					unless: [{ do: 'handle', handle, asked: ASKED }],
					datums: [{ key: 'type', content: type }, ...aliasDatums(handle, '#type', 'h')],
				})
				id = keys.type as Id
			} catch (error) {
				if (!isRefusal(error, 'already-there')) throw error
				id = (await this.#byHandle(handle)) as Id
			}
		}
		this.#types.set(id, type)
		return id
	}

	async #typeName(id: Id): Promise<string> {
		let name = this.#types.get(id)
		if (name === undefined) {
			name = String((await this.#get([id]))[0]?.content)
			this.#types.set(id, name)
		}
		return name
	}

	// ── DNA ─────────────────────────────────────────────────────────────────────

	async #byHandle(handle: string): Promise<Id | undefined> {
		await this.#net.boot()
		return (await this.#net.ask({ do: 'handle', handle, asked: ASKED })).datums[0]
	}

	async #get(ids: Id[]) {
		return (await this.#net.ask({ do: 'get', ids })).datums
	}

	async #state(thing: Id): Promise<Map<Id, Fact[]>> {
		return byField((await this.#net.ask({ do: 'state', thing, asked: ASKED })).state)
	}

	async #members(set: Id, fields: Id[]): Promise<DnaMember[]> {
		const all: DnaMember[] = []
		let from: string | undefined
		for (;;) {
			const { sets } = await this.#net.ask({
				do: 'members',
				set,
				fields,
				part: { most: PAGE, ...(from ? { from } : {}) },
				asked: ASKED,
			})
			all.push(...(sets[0]?.members ?? []))
			if (!sets[0]?.more || !sets[0].next) return all
			from = sets[0].next
		}
	}

	/** Every datum that connects `to` in `role`. */
	async #connecting(to: Id, role: Id, without?: { role: Id }[]): Promise<Datum[]> {
		const all: Datum[] = []
		let from: string | undefined
		for (;;) {
			const { answers } = await this.#net.ask({
				do: 'connecting',
				connects: [{ to, role }],
				...(without ? { without } : {}),
				part: { most: PAGE, ...(from ? { from } : {}) },
				asked: ASKED,
			})
			all.push(...(answers[0]?.datums ?? []))
			if (!answers[0]?.more || !answers[0].next) return all
			from = answers[0].next
		}
	}

	/** Puts a fact in the place of what its field held. */
	async #setFact(
		thing: Id,
		field: Id,
		content: string,
		by: Id,
		old: Fact[] | undefined,
		more: Record<string, Id> = {},
	): Promise<void> {
		await this.#net.ask({
			do: 'capture',
			by,
			datums: [{ content, connects: { subject: thing, field, ...more, ...follows(old) } }],
		})
	}

	/** Adds a fact beside the others in a field that holds many. */
	async #addFact(thing: Id, field: Id, content: string, by: Id): Promise<void> {
		await this.#net.ask({ do: 'capture', by, datums: [{ content, connects: { subject: thing, field } }] })
	}
}

/** The datums that attach a handle to `of`. */
function aliasDatums(handle: string, of: string, key: string): NewDatum[] {
	return [{ key, content: handle }, { connects: { alias: `#${key}`, of } }]
}

function follows(old: Fact[] | undefined): Record<string, Id[]> {
	return old?.length ? { follows: old.map((fact) => fact.id) } : {}
}

/** Where a datum stands in the order of recording: DNA numbers them as they are written. */
function byOrder(a: Id, b: Id): number {
	return Number(a.slice(a.indexOf('/') + 1)) - Number(b.slice(b.indexOf('/') + 1))
}

function newest(facts: Fact[] | undefined): Fact | undefined {
	return facts?.reduce<Fact | undefined>(
		(best, fact) => (!best || byOrder(fact.id, best.id) > 0 ? fact : best),
		undefined,
	)
}

function byField(state: FieldState[]): Map<Id, Fact[]> {
	return new Map(state.map((field) => [field.field, field.facts ?? []]))
}

function latestBy<T>(items: T[], key: (item: T) => string): T[] {
	return [...new Map(items.map((item) => [key(item), item])).values()]
}

function parse<T>(content: unknown): T {
	return JSON.parse(String(content)) as T
}

function noDatum(error: unknown): undefined {
	if (
		isRefusal(error, 'no-datum') ||
		isRefusal(error, 'another-store') ||
		isRefusal(error, 'not-an-identity') ||
		isRefusal(error, 'not-held')
	) {
		return undefined
	}
	throw error
}

function isRetraction(text: Fact | undefined): boolean {
	return text?.content === REMOVED && Boolean(text.connects.replaces)
}

function isDnaId(value: string): boolean {
	return /^[0-9a-z]{8}\/\d+$/.test(value)
}

function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0
}

function byHandle(a: { handle: string }, b: { handle: string }): number {
	return compare(a.handle, b.handle)
}

function writeToken(point: Id): string {
	return TOKEN_PREFIX + Buffer.from(point).toString('base64url')
}

function invalidToken(token: string): CynapseError {
	return new CynapseError(`"${token}" is not a change token`, { code: 'invalid_token' })
}

function readToken(token: string): Id {
	const payload = token.slice(TOKEN_PREFIX.length)
	if (!token.startsWith(TOKEN_PREFIX) || !/^[A-Za-z0-9_-]+$/.test(payload)) throw invalidToken(token)
	const point = Buffer.from(payload, 'base64url').toString()
	if (!isDnaId(point)) throw invalidToken(token)
	return point
}

function article(kind: ParticipantKind): string {
	return `${kind === 'agent' ? 'an' : 'a'} ${kind}`
}

function validateHandle(handle: string): void {
	// A handle shaped like a DNA id would shadow one. `:` lets a readable reference
	// (`gh:spikyuni/cynapse`) be the handle of its subject's channel.
	if (!/^[a-z0-9][a-z0-9._/:-]*$/i.test(handle) || isDnaId(handle)) {
		throw new CynapseError(`"${handle}" is not a valid channel handle (letters, digits, . _ / : -)`, {
			code: 'invalid_handle',
		})
	}
}

/**
 * The channel's kind, after checking that the input is consistent with it: an address
 * channel has a subject and an owner and is not anchored, and a work channel has no owner.
 */
function validateKind(input: CreateChannelInput): ChannelKind {
	const bad = (message: string) => new CynapseError(message, { code: 'invalid_input' })
	if (input.subject && (input.anchor || input.key)) throw bad('a channel keyed by a subject takes no anchor or key')
	const kind = input.kind ?? 'work'
	if (kind === 'address') {
		if (input.anchor) throw bad('an address channel cannot branch from an anchor')
		if (!input.subject) throw bad('an address channel needs a subject; use registerAddress to mint one')
		if (!input.owner) throw bad('an address channel needs an owner')
	} else if (input.owner) {
		throw bad('a work channel has members, not an owner')
	}
	return kind
}

/**
 * A name made into a valid handle: runs of other characters become `-`, then the start is
 * trimmed to a letter or digit and trailing dashes are dropped. The trims scan indexes rather
 * than use a backtracking regex, because the name is caller-supplied and `/-+$/` is quadratic
 * on long runs of `-` that do not end the string.
 */
function handleOf(name: string): string {
	const replaced = name.replace(/[^a-z0-9._/:-]+/gi, '-')
	let start = 0
	while (start < replaced.length && !isAlphanumeric(replaced.charCodeAt(start))) start++
	let end = replaced.length
	while (end > start && replaced.charCodeAt(end - 1) === 0x2d) end--
	return replaced.slice(start, end)
}

function isAlphanumeric(code: number): boolean {
	return (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)
}

/** The subject a participant's address channel is keyed by (ADR-0012). */
function addressOf(participantId: string): SubjectId {
	return { store: 'cynapse', nativeId: participantId }
}

/** A registration key is namespaced by its registrar: `<registrar>:<rest>`. */
function validateParticipantKey(key: string): void {
	if (!/^[^\s:]+:\S+$/.test(key)) {
		throw new CynapseError(
			`"${key}" is not a namespaced registration key; prefix it with the registrar, such as cyberlegion:role/reviewer`,
			{ code: 'invalid_input' },
		)
	}
}

function validateParticipantName(name: string): string {
	const trimmed = name.trim()
	if (!trimmed) throw new CynapseError('a participant needs a name', { code: 'invalid_input' })
	return trimmed
}

/** A subject as a plain object, so one passed with extra fields is stored and compared as itself. */
function subjectOf(subject: SubjectId): SubjectId {
	return { store: subject.store, nativeId: subject.nativeId }
}

function headerOf({ data: _data, ...entry }: Entry): Entry {
	return { ...entry, body: '' }
}

function mergeFilters(view: ViewFilter, extra: ViewFilter): ViewFilter {
	const both = <T>(a?: T[], b?: T[]) => (a && b ? a.filter((x) => b.includes(x)) : (a ?? b))
	return {
		types: both(view.types, extra.types),
		excludeTypes: [...(view.excludeTypes ?? []), ...(extra.excludeTypes ?? [])],
		tags: both(view.tags, extra.tags),
		authors: both(view.authors, extra.authors),
		excludeTags: [...(view.excludeTags ?? []), ...(extra.excludeTags ?? [])],
		excludeAuthors: [...(view.excludeAuthors ?? []), ...(extra.excludeAuthors ?? [])],
	}
}

function matches(entry: Entry, filter: ViewFilter): boolean {
	// A prefix is matched literally and by case.
	const isType = (type: string) =>
		type.endsWith('.*') ? entry.type.startsWith(type.slice(0, -1)) : entry.type === type
	if (filter.types?.length && !filter.types.some(isType)) return false
	if (filter.excludeTypes?.some(isType)) return false
	if (filter.tags?.length && !filter.tags.some((tag) => entry.tags.includes(tag))) return false
	if (filter.excludeTags?.some((tag) => entry.tags.includes(tag))) return false
	if (filter.authors?.length && !filter.authors.includes(entry.author)) return false
	return !filter.excludeAuthors?.includes(entry.author)
}

/** Tags as a set, in a stable order, so the same tags given in another order compare equal. */
function normalizeTags(tags: string[] = []): string[] {
	return [...new Set(tags)].sort()
}
