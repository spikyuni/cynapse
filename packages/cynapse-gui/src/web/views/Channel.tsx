import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { short } from '../../core/ids.ts'
import type { MemberRow, Wait } from '../../core/members.ts'
import type { Channel as ChannelData, Entry, EntryPoint, StateRecord } from '../../core/model.ts'
import { EntryLine, EntryLink, Link, Loading, Refs, RefText, Tag, TypeChip } from '../components.tsx'
import { navigate, Participants, post, useApi, useKeys, useListNav, useName } from '../data.ts'
import { AnswerBox } from './Triage.tsx'

type Child = { handle: string; title: string; type: string; state: string; anchorEntry?: string }

type ChannelInfo = {
	channel: ChannelData
	anchor?: EntryPoint
	members: MemberRow[]
	waits: Wait[]
	children: Child[]
	pinned: Entry[]
	views: string[]
	states: StateRecord[]
	/** The ruling on each ruled decision, by the decision's id. */
	rulings: Record<string, { id: string; type: string; author: string; body: string }>
	/** The channel of each entry id in refs and payloads. */
	idRefs: Record<string, string>
}

/** Orders entries as a reply tree: each root followed by its replies, depth-first. */
function threaded(entries: Entry[]): { entry: Entry; depth: number }[] {
	const ids = new Set(entries.map((e) => e.id))
	const kids = new Map<string, Entry[]>()
	const roots: Entry[] = []
	for (const e of entries) {
		if (e.parent && ids.has(e.parent)) kids.set(e.parent, [...(kids.get(e.parent) ?? []), e])
		else roots.push(e)
	}
	const out: { entry: Entry; depth: number }[] = []
	const walk = (e: Entry, depth: number) => {
		out.push({ entry: e, depth })
		for (const k of kids.get(e.id) ?? []) walk(k, depth + 1)
	}
	for (const r of roots) walk(r, 0)
	return out
}

function Timeline(props: { handle: string; compact?: boolean }) {
	const { data } = useApi<Entry[]>(`/api/channels/${encodeURIComponent(props.handle)}/entries`)
	if (!data) return <Loading />
	return (
		<div className={props.compact ? 'timeline compact' : 'timeline'}>
			{data.map((e) => (
				<EntryLine key={e.id} entry={e} />
			))}
		</div>
	)
}

function RulingBox(props: { entry: Entry; ruling: 'ratify' | 'override'; onDone: () => void }) {
	const [body, setBody] = useState('')
	const [error, setError] = useState<string>()
	const submit = async () => {
		try {
			await post('/api/rule', { ref: props.entry.id, ruling: props.ruling, body })
			props.onDone()
		} catch (err) {
			setError((err as Error).message)
		}
	}
	return (
		<form
			className="action-box"
			onSubmit={(e) => {
				e.preventDefault()
				void submit()
			}}
		>
			<textarea
				// biome-ignore lint/a11y/noAutofocus: the box opens on an explicit keypress
				autoFocus
				value={body}
				placeholder={
					props.ruling === 'ratify' ? 'Optional note (Ctrl+Enter to ratify)' : 'The Council outcome (required)'
				}
				onChange={(e) => setBody(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === 'Escape') props.onDone()
					if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit()
				}}
			/>
			<div className="row">
				<button type="submit" disabled={props.ruling === 'override' && !body.trim()}>
					{props.ruling === 'ratify' ? 'Ratify' : 'Override'}
				</button>
				<button type="button" onClick={props.onDone}>
					Cancel
				</button>
				{error ? <span className="error">{error}</span> : null}
			</div>
		</form>
	)
}

function Sidebar({ info }: { info: ChannelInfo }) {
	const name = useName()
	const open = info.states.filter((s) => s.status === 'open')
	return (
		<aside className="side-panel">
			<h3>Members</h3>
			<div className="table">
				{info.members.map((m) => (
					<div key={m.participant} className="tr">
						<span className={`author kind-${m.kind ?? 'agent'}`}>{name(m.participant)}</span>
						<span className="muted grow">{m.role}</span>
						<span className="muted" title="cursor: last read entry">
							{m.cursor ? `@${short(m.cursor)}` : '@—'}
						</span>
						{m.unread ? <span className="count">{m.unread}</span> : null}
					</div>
				))}
			</div>
			<h3>Waiting</h3>
			{info.waits.length === 0 ? <p className="empty">0 waits</p> : null}
			{info.waits.map((w) => (
				<div key={`${w.waiter}-${w.on}-${w.kind}`} className="wait">
					<span className="author">{name(w.waiter)}</span> → <span className="pill warn">{name(w.on)}</span>{' '}
					<span className="muted">
						{w.kind}
						{w.entry ? (
							<>
								{' '}
								<EntryLink handle={w.channel} id={w.entry} />
							</>
						) : null}
					</span>
				</div>
			))}
			<h3>Open state</h3>
			{open.length === 0 ? <p className="empty">0 open records</p> : null}
			{open.map((s) => (
				<div key={s.key} className="wait">
					<span className="pill">{s.type}</span> {s.key}
					{s.participant ? <span className="muted"> · {name(s.participant)}</span> : null}
				</div>
			))}
			{info.pinned.length ? (
				<>
					<h3>Pinned</h3>
					{info.pinned.map((e) => (
						<div key={e.id} className="pinned">
							<EntryLink handle={e.channel} id={e.id} /> <RefText text={e.body} idRefs={info.idRefs} />
						</div>
					))}
				</>
			) : null}
			{info.children.length ? (
				<>
					<h3>Child channels</h3>
					{info.children.map((c) => (
						<div key={c.handle} className="wait">
							<Link className="seq" to={{ view: 'channel', handle: c.handle }}>
								{c.handle}
							</Link>{' '}
							<span className={`pill state-${c.state}`}>{c.state}</span>
						</div>
					))}
				</>
			) : null}
		</aside>
	)
}

export function Channel(props: { handle: string; entry?: string; side?: string }) {
	const base = `/api/channels/${encodeURIComponent(props.handle)}`
	const { data: info, error } = useApi<ChannelInfo>(base)
	const { council, name } = useContext(Participants)
	const [view, setView] = useState<string>('')
	const [types, setTypes] = useState<string[]>([])
	const [tag, setTag] = useState<string>()
	const [threads, setThreads] = useState(false)
	const [inline, setInline] = useState(new Set<string>())
	const [action, setAction] = useState<{ id: string; kind: 'answer' | 'ratify' | 'override' }>()

	useEffect(() => {
		setView(info?.channel.lifecycle === 'reconciled' && info.views.includes('distilled') ? 'distilled' : '')
		setTypes([])
		setTag(undefined)
	}, [info?.channel.handle, info?.channel.lifecycle, info?.views])

	const query = new URLSearchParams()
	if (view) query.set('view', view)
	if (tag) query.set('tags', tag)
	const { data: all } = useApi<Entry[]>(`${base}/entries?${query}`)

	const shown = useMemo(() => {
		const list = (all ?? []).filter((e) => !types.length || types.includes(e.type))
		return threads ? threaded(list) : list.map((entry) => ({ entry, depth: 0 }))
	}, [all, types, threads])
	const typeFacets = useMemo(() => [...new Set((all ?? []).map((e) => e.type))], [all])
	const tagFacets = useMemo(() => [...new Set((all ?? []).flatMap((e) => e.tags))], [all])

	const childAt = useMemo(() => new Map((info?.children ?? []).map((c) => [c.anchorEntry, c])), [info?.children])
	const openAsk = useMemo(
		() =>
			new Map(
				(info?.states ?? [])
					.filter((s) => s.status === 'open' && s.type === 'needs-input' && s.participant === council)
					.flatMap((s) => {
						const asked = all?.find((e) => e.id === s.entryId)
						const options = (s.value as { options?: unknown } | undefined)?.options
						return asked
							? [[asked.id, { key: s.key, options: Array.isArray(options) ? options.map(String) : undefined }] as const]
							: []
					}),
			),
		[info?.states, all, council],
	)

	const initial = Math.max(
		0,
		shown.findIndex((row) => row.entry.id === props.entry),
	)
	const openEntry = useCallback(
		(i: number) => {
			const e = shown[i]?.entry
			if (!e) return
			const child = childAt.get(e.id)
			if (child) navigate({ view: 'channel', handle: props.handle, entry: e.id, side: child.handle })
			else if (e.type.endsWith('.decision')) navigate({ view: 'provenance', entry: e.id })
		},
		[shown, childAt, props.handle],
	)
	const [index, setIndex] = useListNav(shown.length, openEntry, initial)
	useEffect(() => {
		if (props.entry === undefined) return
		const i = shown.findIndex((row) => row.entry.id === props.entry)
		if (i >= 0) setIndex(i)
	}, [props.entry, shown, setIndex])
	const current = shown[index]?.entry
	useEffect(() => {
		if (current && current.channel === props.handle) {
			const hash = `#${current.id}`
			if (window.location.hash !== hash)
				window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`)
		}
	}, [current, props.handle])

	/** A decision the Council can still rule on: one ruling per decision. */
	const rulable = useCallback((e: Entry) => e.type.endsWith('.decision') && !info?.rulings[e.id], [info?.rulings])

	useKeys(
		useMemo(
			() => ({
				v: () => info?.views.includes('distilled') && setView((v) => (v ? '' : 'distilled')),
				t: () => setThreads((x) => !x),
				r: () => void post(`${base}/read`, {}),
				o: () =>
					current &&
					childAt.has(current.id) &&
					setInline((prev) => {
						const next = new Set(prev)
						if (next.has(current.id)) next.delete(current.id)
						else next.add(current.id)
						return next
					}),
				s: () => {
					const child = current && childAt.get(current.id)
					if (child) navigate({ view: 'channel', handle: props.handle, entry: current.id, side: child.handle })
				},
				x: () => props.side && navigate({ view: 'channel', handle: props.handle, entry: current?.id }),
				p: () => current?.type.endsWith('.decision') && navigate({ view: 'provenance', entry: current.id }),
				a: () => current && openAsk.has(current.id) && setAction({ id: current.id, kind: 'answer' }),
				R: () => current && rulable(current) && setAction({ id: current.id, kind: 'ratify' }),
				O: () => current && rulable(current) && setAction({ id: current.id, kind: 'override' }),
				Escape: () => setAction(undefined),
			}),
			[info?.views, base, current, childAt, props.handle, props.side, openAsk, rulable],
		),
	)

	if (!info) return <Loading error={error} />
	const { channel } = info
	const me = info.members.find((m) => m.participant === council)
	return (
		<div className={props.side ? 'split' : 'with-side'}>
			<div className="view">
				<header className="channel-head">
					<div className="row">
						<TypeChip type={channel.type} />
						<h1>{channel.title}</h1>
						<span className={`pill state-${channel.lifecycle}`}>{channel.lifecycle}</span>
					</div>
					<div className="muted">
						<code>{channel.handle}</code>
						{channel.aliases.length ? ` (was ${channel.aliases.join(', ')})` : ''}
						{info.anchor ? (
							<>
								{' '}
								· branched from <EntryLink handle={info.anchor.handle} id={info.anchor.entry} />
							</>
						) : null}
						{channel.conventions.length ? ` · conventions: ${channel.conventions.join(', ')}` : ''}
						{me && channel.stats.last
							? ` · you read to ${me.cursor ? short(me.cursor) : 'nothing'} of ${short(channel.stats.last)}`
							: ''}
					</div>
					{channel.purpose ? <p>{channel.purpose}</p> : null}
					<Refs refs={channel.refs} idRefs={info.idRefs} />
				</header>

				<div className="toolbar">
					{info.views.includes('distilled') ? (
						<span className="segmented">
							<button type="button" className={view ? '' : 'active'} onClick={() => setView('')}>
								raw
							</button>
							<button
								type="button"
								className={view === 'distilled' ? 'active' : ''}
								onClick={() => setView('distilled')}
							>
								distilled
							</button>
							<kbd>v</kbd>
						</span>
					) : null}
					<button type="button" className={threads ? 'active' : ''} onClick={() => setThreads((x) => !x)}>
						threads <kbd>t</kbd>
					</button>
					<button type="button" onClick={() => void post(`${base}/read`, {})}>
						mark read <kbd>r</kbd>
					</button>
				</div>
				<div className="toolbar facets">
					{typeFacets.map((t) => (
						<TypeChip
							key={t}
							type={t}
							active={types.includes(t)}
							onClick={() => setTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))}
						/>
					))}
					{tagFacets.map((t) => (
						<Tag
							key={t}
							tag={tag === t ? `${t} ✕` : t}
							onClick={() => setTag((prev) => (prev === t ? undefined : t))}
						/>
					))}
				</div>

				<div className="timeline">
					{shown.length === 0 ? <p className="empty">0 entries match</p> : null}
					{shown.map(({ entry, depth }, i) => {
						const child = childAt.get(entry.id)
						const isDecision = entry.type.endsWith('.decision')
						const ruling = info.rulings[entry.id]
						const askKey = openAsk.get(entry.id)
						return (
							<div key={entry.id} style={{ marginLeft: `${depth * 1.5}rem` }}>
								<EntryLine entry={entry} selected={i === index} idRefs={info.idRefs}>
									{child ? (
										<div className="anchor-box">
											⤷ child channel <TypeChip type={child.type} />{' '}
											<Link className="seq" to={{ view: 'channel', handle: child.handle }}>
												{child.handle}
											</Link>{' '}
											<span className={`pill state-${child.state}`}>{child.state}</span>
											<button
												type="button"
												className="inline"
												onClick={() =>
													setInline((prev) => {
														const next = new Set(prev)
														if (next.has(entry.id)) next.delete(entry.id)
														else next.add(entry.id)
														return next
													})
												}
											>
												<kbd>o</kbd> {inline.has(entry.id) ? 'collapse' : 'inline'}
											</button>
											<Link
												className="inline"
												to={{ view: 'channel', handle: props.handle, entry: entry.id, side: child.handle }}
											>
												<kbd>s</kbd> side by side
											</Link>
											{inline.has(entry.id) ? <Timeline handle={child.handle} compact /> : null}
										</div>
									) : null}
									{isDecision ? (
										<div className="row">
											<Link className="inline" to={{ view: 'provenance', entry: entry.id }}>
												<kbd>p</kbd> provenance
											</Link>
											{ruling ? (
												<span className="ruling">
													<TypeChip type={ruling.type} /> by {name(ruling.author)} in{' '}
													<EntryLink handle={entry.channel} id={ruling.id} />
													{ruling.body ? <>: {ruling.body}</> : null}
												</span>
											) : (
												<>
													<button
														type="button"
														className="inline"
														onClick={() => setAction({ id: entry.id, kind: 'ratify' })}
													>
														<kbd>R</kbd> ratify
													</button>
													<button
														type="button"
														className="inline"
														onClick={() => setAction({ id: entry.id, kind: 'override' })}
													>
														<kbd>O</kbd> override
													</button>
												</>
											)}
										</div>
									) : null}
									{askKey && action?.id !== entry.id ? (
										<button
											type="button"
											className="inline"
											onClick={() => setAction({ id: entry.id, kind: 'answer' })}
										>
											<kbd>a</kbd> answer as the Council
										</button>
									) : null}
									{action?.id === entry.id && action.kind === 'answer' && askKey ? (
										<AnswerBox
											channel={props.handle}
											asked={{ key: askKey.key }}
											options={askKey.options}
											onDone={() => setAction(undefined)}
										/>
									) : null}
									{action?.id === entry.id && action.kind !== 'answer' ? (
										<RulingBox entry={entry} ruling={action.kind} onDone={() => setAction(undefined)} />
									) : null}
								</EntryLine>
							</div>
						)
					})}
				</div>
			</div>
			{props.side ? (
				<div className="view side-channel">
					<div className="row">
						<h2 className="grow">
							<Link to={{ view: 'channel', handle: props.side }}>{props.side}</Link>
						</h2>
						<Link className="inline" to={{ view: 'channel', handle: props.handle, entry: props.entry }}>
							<kbd>x</kbd> close
						</Link>
					</div>
					<Timeline handle={props.side} />
				</div>
			) : (
				<Sidebar info={info} />
			)}
		</div>
	)
}
