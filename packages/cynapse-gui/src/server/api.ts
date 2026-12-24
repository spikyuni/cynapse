// The GUI's HTTP API: JSON over a cynapse store. The UI uses it, and so can an agent —
// every view the Council sees is one `curl` away ("robot mode").
import { Hono } from 'hono'
import { ActionError, answer, ruleOnDecision, rulings } from '../core/actions.ts'
import { foldGraph } from '../core/graph.ts'
import { hierarchy } from '../core/hierarchy.ts'
import { members, waits } from '../core/members.ts'
import { COUNCIL, type Store } from '../core/model.ts'
import { councilId, findParticipant, noReader } from '../core/participants.ts'
import { payloadIdRefs, provenance } from '../core/provenance.ts'
import { triage } from '../core/triage.ts'
import { localOnly } from './guard.ts'

const list = (value: string | undefined) => (value ? value.split(',').filter(Boolean) : undefined)

export type ApiOptions = {
	/** Who reads and writes: an id or a name. Default `council`. */
	participant?: string
	/** The `--db` the store was opened with, named in the commands that register the reader. */
	db?: string
	port?: number
}

export function createApi(store: Store, options: ApiOptions = {}) {
	const council = options.participant ?? COUNCIL
	// Looked up on each request: the Council may register while the GUI runs.
	const reader = async () => findParticipant(await store.participants(), council)?.id
	const app = new Hono().basePath('/api')
	app.use('*', localOnly({ port: options.port }))

	app.onError((err, c) => {
		if (err instanceof ActionError && err.code) return c.json({ error: err.message, code: err.code }, 409)
		if (err instanceof ActionError || err instanceof SyntaxError) return c.json({ error: err.message }, 400)
		throw err
	})

	app.get('/triage', async (c) => {
		const id = await reader()
		return c.json({
			...(await triage(store, id)),
			...(id === undefined && { noReader: noReader(council, options.db) }),
		})
	})
	app.get('/tree', async (c) => c.json(await hierarchy(store, await reader())))
	app.get('/waits', async (c) => c.json(await waits(store)))
	// Everything else speaks in ids; the UI names them from this.
	app.get('/participants', async (c) => c.json({ council: await reader(), items: await store.participants() }))

	app.get('/channels', async (c) => c.json(await store.listChannels({ type: c.req.query('type') || undefined })))

	app.get('/channels/:handle', async (c) => {
		const channel = await store.getChannel(c.req.param('handle'))
		if (!channel) return c.json({ error: `unknown channel: ${c.req.param('handle')}` }, 404)
		const parent = channel.anchor && (await store.getChannel(channel.anchor.channelId))
		const pinned = await Promise.all(channel.pinned.map((id) => store.entry(id)))
		return c.json({
			channel,
			anchor: parent && channel.anchor ? { handle: parent.handle, entry: channel.anchor.entryId } : undefined,
			members: await members(store, channel.id),
			waits: await waits(store, channel.id),
			children: (await store.children(channel.id)).map((s) => ({
				handle: s.handle,
				title: s.title,
				type: s.type,
				state: s.lifecycle,
				anchorEntry: s.anchor?.entryId,
			})),
			pinned: pinned.filter((e) => e !== undefined),
			views: (await store.views(channel.id)).map((v) => v.name),
			states: await store.states({ channel: channel.id }),
			rulings: await rulings(store, channel.id),
			idRefs: await payloadIdRefs(store, await store.entries(channel.id)),
		})
	})

	app.get('/channels/:handle/entries', async (c) => {
		const handle = c.req.param('handle')
		if (!(await store.getChannel(handle))) return c.json({ error: `unknown channel: ${handle}` }, 404)
		return c.json(
			await store.entries(handle, {
				view: c.req.query('view') || undefined,
				types: list(c.req.query('types')),
				tags: list(c.req.query('tags')),
			}),
		)
	})

	app.get('/search', async (c) =>
		c.json(
			await store.search({
				types: list(c.req.query('types')),
				tags: list(c.req.query('tags')),
				channels: list(c.req.query('channels')),
			}),
		),
	)

	app.get('/facets', async (c) => {
		const entries = await store.search({})
		return c.json({
			types: [...new Set(entries.map((e) => e.type))].sort(),
			tags: [...new Set(entries.flatMap((e) => e.tags))].sort(),
		})
	})

	// An entry id holds a `/`, so these take the rest of the path.
	app.get('/entries/:id{.+}', async (c) => {
		const entry = await store.entry(c.req.param('id'))
		return entry ? c.json(entry) : c.json({ error: 'unknown entry' }, 404)
	})

	app.get('/provenance/:id{.+}', async (c) => {
		const trail = await provenance(store, c.req.param('id'))
		return trail ? c.json(trail) : c.json({ error: 'unknown entry' }, 404)
	})

	app.get('/graph/:handle', async (c) => {
		const handle = c.req.param('handle')
		if (!(await store.getChannel(handle))) return c.json({ error: `unknown channel: ${handle}` }, 404)
		return c.json(foldGraph(await store.entries(handle), c.req.query('at') || undefined))
	})

	app.post('/channels/:handle/read', async (c) => {
		const body = await c.req.json<{ entry?: string }>().catch(() => ({}) as { entry?: string })
		await store.markRead(c.req.param('handle'), await councilId(store, council), body.entry)
		return c.json({ ok: true })
	})

	app.post('/answer', async (c) => {
		const body = await c.req.json<{ channel: string; key: string; body: string }>()
		return c.json(await answer(store, body, council))
	})

	app.post('/rule', async (c) => {
		const body = await c.req.json<{ ref: string; ruling: 'ratify' | 'override'; body?: string }>()
		return c.json(await ruleOnDecision(store, body, council))
	})

	return app
}
