// The landing view: what needs the Council's hands.
import type { EntryPoint, Store } from './model.ts'

type NeedsInput = {
	handle: string
	title: string
	/** State key, used to resolve the record; absent when only a wait asks (`awaits`). */
	key?: string
	/** The id of the asking entry. */
	entry: string
	type: string
	author: string
	body: string
	createdAt: string
	question?: string
	/** Choices the asker offers; the Council may still answer freely. */
	options?: string[]
}

type PendingArbitration = {
	handle: string
	title: string
	/** Lifecycle, such as `active` or `escalated`. */
	state: string
	waiting: string[]
	/** Every answer is in, but they disagree. */
	split: boolean
	/** The anchor in the parent channel. */
	anchor?: EntryPoint
}

type UnreadCount = { handle: string; title: string; type: string; count: number; more?: boolean }

export type Triage = { needsInput: NeedsInput[]; arbitrations: PendingArbitration[]; unread: UnreadCount[] }

/** `participant` is absent when the Council is not registered: then nothing waits for it. */
export async function triage(store: Store, participant: string | undefined): Promise<Triage> {
	const channels = await store.listChannels()
	const byId = new Map(channels.map((s) => [s.id, s]))

	const open = participant ? await store.states({ type: 'needs-input', status: 'open', participant }) : []
	const asks = await Promise.all(
		open.map(async (record): Promise<NeedsInput[]> => {
			const channel = byId.get(record.channelId)
			const asked = record.entryId ? await store.entry(record.entryId) : undefined
			if (!channel || !asked) return []
			return [
				{
					handle: channel.handle,
					title: channel.title,
					key: record.key,
					entry: asked.id,
					type: asked.type,
					author: asked.author,
					body: asked.body,
					createdAt: asked.createdAt,
					...questionOf(record.value),
				},
			]
		}),
	)

	// A wait asks too. One that a needs-input state already lists is not listed again.
	const listed = new Set(open.map((record) => record.entryId))
	const waits = (participant ? await store.awaiting(participant) : []).flatMap((asked): NeedsInput[] => {
		const channel = byId.get(asked.channelId)
		if (!channel || listed.has(asked.id)) return []
		return [
			{
				handle: channel.handle,
				title: channel.title,
				entry: asked.id,
				type: asked.type,
				author: asked.author,
				body: asked.body,
				createdAt: asked.createdAt,
			},
		]
	})

	const answers = new Map((await store.states({ type: 'pending-answers' })).map((r) => [r.channelId, r]))
	const arbitrations = channels.flatMap((channel) => {
		const record = answers.get(channel.id)
		const pending = record?.status === 'open'
		const isOpenArbitration = channel.type.endsWith('.arbitration') && !SETTLED.has(channel.lifecycle)
		if (!pending && !isOpenArbitration) return []
		const parent = channel.anchor && byId.get(channel.anchor.channelId)
		return [
			{
				handle: channel.handle,
				title: channel.title,
				state: channel.lifecycle,
				waiting: waitingOf(record?.value),
				split: (record?.value as { split?: unknown } | undefined)?.split === true,
				anchor: parent && channel.anchor ? { handle: parent.handle, entry: channel.anchor.entryId } : undefined,
			},
		]
	})

	const unread = (participant ? await store.unread(participant) : [])
		.flatMap(({ channelId, count, more }) => {
			const channel = byId.get(channelId)
			return channel
				? [{ handle: channel.handle, title: channel.title, type: channel.type, count, ...(more && { more }) }]
				: []
		})
		.sort((a, b) => b.count - a.count)

	return { needsInput: [...asks.flat(), ...waits], arbitrations, unread }
}

/** Lifecycle states in which an arbitration no longer needs anyone. */
const SETTLED = new Set(['closed', 'resolved', 'reconciled', 'archived'])

function questionOf(value: unknown): { question?: string; options?: string[] } {
	const v = value as { question?: unknown; options?: unknown } | undefined
	return {
		...(typeof v?.question === 'string' && { question: v.question }),
		...(Array.isArray(v?.options) && { options: v.options.filter((o): o is string => typeof o === 'string') }),
	}
}

export function waitingOf(value: unknown): string[] {
	const waiting = (value as { waiting?: unknown } | undefined)?.waiting
	return Array.isArray(waiting) ? waiting.filter((w): w is string => typeof w === 'string') : []
}
