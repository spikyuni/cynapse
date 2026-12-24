// Every view has a URL, and every entry a deep link: `/s/<handle>#<id>`, or `/e/<id>` when
// the channel is not known. An entry id holds a `/`, such as `7f3k9m2q/1042`.
import { ENTRY_ID } from '../core/ids.ts'

export type Route =
	| { view: 'triage' }
	| { view: 'tree' }
	| { view: 'channel'; handle: string; entry?: string; side?: string }
	| { view: 'entry'; entry: string }
	| { view: 'provenance'; entry: string }
	| { view: 'graph'; handle: string; at?: string }
	| { view: 'search'; types: string[]; tags: string[] }

const csv = (value: string | null) => (value ? value.split(',').filter(Boolean) : [])
const id = (value: string | null | undefined) => (value && ENTRY_ID.test(value) ? value : undefined)

export function parseRoute(pathname: string, search: string, hash: string): Route {
	const params = new URLSearchParams(search)
	const [, head, a, b] = pathname.split('/').map(decodeURIComponent)
	switch (head) {
		case 'tree':
			return { view: 'tree' }
		case 's':
			if (a) {
				const entry = id(decodeURIComponent(hash.slice(1)))
				const side = params.get('side') ?? undefined
				return { view: 'channel', handle: a, ...(entry && { entry }), ...(side && { side }) }
			}
			break
		case 'e':
		case 'p': {
			const entry = id(`${a}/${b}`)
			if (entry) return { view: head === 'e' ? 'entry' : 'provenance', entry }
			break
		}
		case 'g':
			if (a) {
				const at = id(params.get('at'))
				return { view: 'graph', handle: a, ...(at && { at }) }
			}
			break
		case 'search':
			return { view: 'search', types: csv(params.get('types')), tags: csv(params.get('tags')) }
	}
	return { view: 'triage' }
}

export function routeHref(route: Route): string {
	const enc = encodeURIComponent
	switch (route.view) {
		case 'triage':
			return '/'
		case 'tree':
			return '/tree'
		case 'channel':
			return `/s/${enc(route.handle)}${route.side ? `?side=${enc(route.side)}` : ''}${route.entry ? `#${route.entry}` : ''}`
		case 'entry':
			return `/e/${route.entry}`
		case 'provenance':
			return `/p/${route.entry}`
		case 'graph':
			return `/g/${enc(route.handle)}${route.at ? `?at=${route.at}` : ''}`
		case 'search': {
			const params = new URLSearchParams()
			if (route.types.length) params.set('types', route.types.join(','))
			if (route.tags.length) params.set('tags', route.tags.join(','))
			const query = params.toString().replaceAll('%2C', ',').replaceAll('%3A', ':')
			return `/search${query ? `?${query}` : ''}`
		}
	}
}
