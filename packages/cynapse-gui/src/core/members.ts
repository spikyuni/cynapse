// Who is in a channel, how far they have read, and who is waiting on whom.
import type { Store } from './model.ts'
import { waitingOf } from './triage.ts'

export type MemberRow = {
	participant: string
	role: string
	/** The id of the last entry read; absent when they have read nothing. */
	cursor?: string
	unread: number
	kind?: string
}

export async function members(store: Store, ref: string): Promise<MemberRow[]> {
	const channel = await store.getChannel(ref)
	if (!channel) return []
	// Retracted entries too, so a cursor left on one still marks its place.
	const entries = await store.entries(channel.id, { includeDeleted: true })
	const kinds = new Map((await store.participants()).map((p) => [p.id, p.kind]))
	return channel.members.map((m) => {
		const read = entries.findIndex((e) => e.id === m.cursor)
		return {
			...m,
			unread: entries.slice(read + 1).filter((e) => !e.deleted && e.author !== m.participant).length,
			kind: kinds.get(m.participant),
		}
	})
}

export type Wait = {
	/** A participant, or a channel handle when the channel itself is waiting. */
	waiter: string
	on: string
	channel: string
	/** The id of the asking entry. */
	entry?: string
	kind: string
}

export async function waits(store: Store, ref?: string): Promise<Wait[]> {
	const handles = new Map((await store.listChannels()).map((s) => [s.id, s.handle]))
	const open = await store.states({ channel: ref, status: 'open' })
	const found = await Promise.all(
		open.map(async (record): Promise<Wait[]> => {
			const channel = handles.get(record.channelId)
			// A record on a deleted channel waits on nobody.
			if (!channel) return []
			if (record.type === 'pending-answers') {
				return waitingOf(record.value).map((on) => ({ waiter: channel, on, channel, kind: record.type }))
			}
			if (record.type === 'needs-input' && record.participant) {
				const asked = record.entryId ? await store.entry(record.entryId) : undefined
				const waiter = asked?.author ?? channel
				return [{ waiter, on: record.participant, channel, entry: asked?.id, kind: record.type }]
			}
			return []
		}),
	)
	return found.flat()
}
