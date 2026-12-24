// A decision's provenance: the decision → the anchor that asked for it → the child
// arbitration channel's transcript → the contributions those entries reference.
import { ENTRY_ID, order } from './ids.ts'
import type { Channel, Entry, Store } from './model.ts'

export type Provenance = {
	decision: Entry
	/** The entry the decision replies to; for truss, the `arbitration-needed` anchor. */
	anchor?: Entry
	arbitration?: Channel
	/** The entries of the arbitration channel. */
	transcript: Entry[]
	/** Entries referenced by the anchor, the transcript, and the decision. */
	contributions: Entry[]
	/** Replies to the decision in its own channel. */
	replies: Entry[]
	/** The channel handle of each entry id named in payloads or refs. */
	idRefs: Record<string, string>
}

/** `ref` is the decision's id. */
export async function provenance(store: Store, ref: string): Promise<Provenance | undefined> {
	const decision = await store.entry(ref)
	if (!decision) return undefined
	const anchor = decision.parent ? await store.entry(decision.parent) : undefined
	const arbitration = anchor
		? (await store.children(anchor.channelId)).find((s) => s.anchor?.entryId === anchor.id)
		: undefined
	const transcript = arbitration ? await store.entries(arbitration.id) : []

	const seen = new Set<string>([decision.id, ...(anchor ? [anchor.id] : []), ...transcript.map((e) => e.id)])
	const contributions: Entry[] = []
	for (const source of [...(anchor ? [anchor] : []), ...transcript, decision]) {
		const ids = source.data?.contributions
		const pointers = [
			...source.refs,
			...(Array.isArray(ids) ? ids.filter((i): i is string => typeof i === 'string') : []),
		]
		for (const r of pointers) {
			// A scheme ref (gh:, npm:, https:) points outside cynapse.
			if (/^[a-z]+:/.test(r)) continue
			const found = await store.entry(r)
			if (found && !seen.has(found.id)) {
				seen.add(found.id)
				contributions.push(found)
			}
		}
	}
	contributions.sort((a, b) => a.channel.localeCompare(b.channel) || order(a.id) - order(b.id))

	const replies = (await store.entries(decision.channelId)).filter(
		(e) => e.root === decision.id || e.parent === decision.id,
	)

	const idRefs = await payloadIdRefs(store, [decision, ...(anchor ? [anchor] : []), ...transcript])
	return { decision, anchor, arbitration, transcript, contributions, replies, idRefs }
}

/**
 * The channel handle of each entry id in the entries' refs and payloads (top-level strings
 * and string lists), so the UI can name the entry `handle#1042`.
 */
export async function payloadIdRefs(store: Store, entries: Entry[]): Promise<Record<string, string>> {
	const ids = new Set(
		entries
			.flatMap((entry) => [...entry.refs, ...Object.values(entry.data ?? {}).flat()])
			.filter((value): value is string => typeof value === 'string' && ENTRY_ID.test(value)),
	)
	const found = await Promise.all([...ids].map((id) => store.entry(id)))
	return Object.fromEntries(found.flatMap((entry) => (entry ? [[entry.id, entry.channel]] : [])))
}
