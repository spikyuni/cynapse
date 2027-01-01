// The Council's few write actions, written as ordinary entries and state changes.
import { short } from './ids.ts'
import type { Entry, Store } from './model.ts'
import { councilId } from './participants.ts'

export class ActionError extends Error {
	/** Set when the action conflicts with what is already recorded, such as `already_ruled`. */
	constructor(
		message: string,
		readonly code?: string,
	) {
		super(message)
	}
}

type Ruling = { id: string; type: string; author: string; body: string }

const isRuling = (e: Entry) => /\.(ratify|override)$/.test(e.type)

/** Each ruled decision in a channel, by the decision's id, with the ruling that settled it. */
export async function rulings(store: Store, ref: string): Promise<Record<string, Ruling>> {
	const out: Record<string, Ruling> = {}
	for (const e of await store.entries(ref)) {
		if (isRuling(e) && e.parent !== undefined && !(e.parent in out)) {
			out[e.parent] = { id: e.id, type: e.type, author: e.author, body: e.body }
		}
	}
	return out
}

/** Answers what asks the Council: a needs-input record by its `key`, or an entry that awaits them. */
export async function answer(
	store: Store,
	input: { channel: string; body: string; choice?: string } & ({ key: string } | { entry: string }),
	reader?: string,
): Promise<Entry> {
	const council = await councilId(store, reader)
	const open = await store.states({ channel: input.channel, type: 'needs-input', status: 'open', participant: council })
	const byKey = 'key' in input
	const record = open.find((r) => (byKey ? r.key === input.key : r.entryId === input.entry))
	if (byKey && !record) throw new ActionError(`no open needs-input '${input.key}' for the Council in ${input.channel}`)
	// A reply to the asking entry is what ends the Council's wait on it.
	const asked = byKey ? record?.entryId : input.entry
	if (!byKey && !record && !(await awaited(store, council, input.channel, input.entry))) {
		throw new ActionError(`${short(input.entry)} in ${input.channel} waits for no answer from the Council`)
	}
	const entry = await store.append(input.channel, {
		author: council,
		type: 'council.answer',
		body: input.body,
		parent: asked,
		...(input.choice !== undefined && {
			data: { choice: input.choice, question: (record?.value as { question?: unknown } | undefined)?.question },
		}),
	})
	if (record) {
		await store.setState(
			input.channel,
			{
				key: record.key,
				type: record.type,
				status: 'resolved',
				participant: council,
				entryId: record.entryId,
				value: record.value,
			},
			council,
		)
	}
	return entry
}

async function awaited(store: Store, participant: string, ref: string, entry: string): Promise<boolean> {
	const channel = await store.getChannel(ref)
	return (await store.awaiting(participant)).some((e) => e.id === entry && e.channelId === channel?.id)
}

export async function ruleOnDecision(
	store: Store,
	/** `ref` is the decision's id. */
	input: { ref: string; ruling: 'ratify' | 'override'; body?: string },
	reader?: string,
): Promise<Entry> {
	const decision = await store.entry(input.ref)
	if (!decision?.type.endsWith('.decision')) throw new ActionError(`${short(input.ref)} is not a decision`)
	if (decision.deleted) throw new ActionError(`${short(input.ref)} was deleted, so it cannot be ruled on`)
	const note = input.body?.trim()
	if (input.ruling === 'override' && !note) throw new ActionError('an override needs the Council outcome')
	const namespace = decision.type.slice(0, -'.decision'.length)
	// The check and the write are one step in the store, so of two rulings racing on the
	// same decision only one lands.
	const result = await store.appendUnless(
		decision.channelId,
		{
			author: await councilId(store, reader),
			type: `${namespace}.${input.ruling}`,
			body: note || 'Ratified.',
			parent: decision.id,
		},
		{ parent: decision.id, types: [`${namespace}.ratify`, `${namespace}.override`] },
	)
	if (!result.appended) {
		const verb = result.existing.type.endsWith('.ratify') ? 'ratified' : 'overridden'
		throw new ActionError(`${short(input.ref)} was already ${verb} in ${short(result.existing.id)}`, 'already_ruled')
	}
	return result.entry
}
