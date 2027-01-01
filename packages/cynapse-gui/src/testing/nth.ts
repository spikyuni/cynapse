import type { Store } from '../core/model.ts'

/** The id of a channel's `n`th entry, counting from 1. Ids are minted, so tests look them up. */
export async function nth(store: Store, channel: string, n: number): Promise<string> {
	const entry = (await store.entries(channel))[n - 1]
	if (!entry) throw new Error(`${channel} has no entry ${n}`)
	return entry.id
}
