// cynapse's ids are DNA ids, such as `7f3k9m2q/1042`: the store, then the order it
// recorded things in. Browser-safe: the UI uses these too.

export const ENTRY_ID = /^[0-9a-z]{8}\/\d+$/

/** What a person reads: `#1042`. Links and API calls keep the full id. */
export function short(id: string): string {
	return ENTRY_ID.test(id) ? `#${id.slice(id.indexOf('/') + 1)}` : id
}

/** Where an id stands in the order of recording, within one store. */
export function order(id: string): number {
	return Number(id.slice(id.indexOf('/') + 1))
}
