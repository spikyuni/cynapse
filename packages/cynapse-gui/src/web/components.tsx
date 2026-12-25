import type { MouseEvent, ReactNode } from 'react'
import { ENTRY_ID, short } from '../core/ids.ts'
import type { Entry } from '../core/model.ts'
import { linkRef, splitRefs } from '../core/refs.ts'
import { navigate, useName } from './data.ts'
import { type Route, routeHref } from './route.ts'

export function Link(props: { to: Route | string; children: ReactNode; className?: string; title?: string }) {
	const href = typeof props.to === 'string' ? props.to : routeHref(props.to)
	const onClick = (event: MouseEvent) => {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
		event.preventDefault()
		navigate(href)
	}
	return (
		<a href={href} onClick={onClick} className={props.className} title={props.title}>
			{props.children}
		</a>
	)
}

/** A link to an entry, read as `handle#1042`, or `#1042` within its own channel. */
export function EntryLink(props: { handle: string; id: string; bare?: boolean; className?: string }) {
	return (
		<Link
			className={props.className ?? 'ref'}
			to={{ view: 'channel', handle: props.handle, entry: props.id }}
			title={props.id}
		>
			{props.bare ? short(props.id) : `${props.handle}${short(props.id)}`}
		</Link>
	)
}

/** `idRefs` names the channel of each entry id it knows. */
function RefAnchor({ text, idRefs }: { text: string; idRefs?: Record<string, string> }) {
	const handle = idRefs?.[text]
	if (handle) return <EntryLink handle={handle} id={text} />
	const link = linkRef(text)
	if (!link.href) return <span className="ref">{text}</span>
	if (link.external)
		return (
			<a className="ref ext" href={link.href} target="_blank" rel="noreferrer">
				{link.text}
			</a>
		)
	return (
		<Link className="ref" to={link.href} title={text}>
			{link.text}
		</Link>
	)
}

/** Prose with every reference shorthand and entry id rendered as a link. */
export function RefText({ text, idRefs }: { text: string; idRefs?: Record<string, string> }) {
	const parts = splitRefs(text)
	// A matched id reads as `#1042`, so keep the matched text to look it up by.
	const raw = (part: { text: string; href?: string }) =>
		part.href?.startsWith('/e/') ? part.href.slice('/e/'.length) : part.text
	return (
		<>
			{parts.map((part, i) =>
				typeof part === 'string' ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: parts are positional and static
					<span key={i}>{part}</span>
				) : (
					// biome-ignore lint/suspicious/noArrayIndexKey: parts are positional and static
					<RefAnchor key={i} text={raw(part)} idRefs={idRefs} />
				),
			)}
		</>
	)
}

export function Refs({ refs, idRefs }: { refs: string[]; idRefs?: Record<string, string> }) {
	if (!refs.length) return null
	return (
		<span className="refs">
			{refs.map((r) => (
				<RefAnchor key={r} text={r} idRefs={idRefs} />
			))}
		</span>
	)
}

/** A type chip, colored by the type's family. */
export function TypeChip({ type, onClick, active }: { type: string; onClick?: () => void; active?: boolean }) {
	const family = /decision|ratify|override|consensus/.test(type)
		? 'decision'
		: /escalation|needs-input|arbitration-needed|gate/.test(type)
			? 'alert'
			: /answer/.test(type)
				? 'answer'
				: 'plain'
	const className = `chip chip-${family}${active ? ' active' : ''}`
	return onClick ? (
		<button type="button" className={className} onClick={onClick}>
			{type}
		</button>
	) : (
		<span className={className}>{type}</span>
	)
}

export function Tag({ tag, onClick }: { tag: string; onClick?: () => void }) {
	return onClick ? (
		<button type="button" className="tag" onClick={onClick}>
			#{tag}
		</button>
	) : (
		<span className="tag">#{tag}</span>
	)
}

export function time(iso: string) {
	return new Date(iso).toISOString().slice(5, 16).replace('T', ' ')
}

/** One entry: header line, body with linked refs, and its tags. */
export function EntryLine(props: {
	entry: Entry
	selected?: boolean
	showChannel?: boolean
	/** The channel of each entry id named in the body, refs, or payload. */
	idRefs?: Record<string, string>
	children?: ReactNode
}) {
	const { entry } = props
	const name = useName()
	return (
		<div className="entry" data-selected={props.selected} id={`e-${entry.id}`}>
			<div className="entry-head">
				<EntryLink className="seq" handle={entry.channel} id={entry.id} bare={!props.showChannel} />
				<span className="author">{name(entry.author)}</span>
				<TypeChip type={entry.type} />
				{entry.parent ? (
					<span className="muted" title={entry.parent}>
						↳ {short(entry.parent)}
					</span>
				) : null}
				<span className="muted grow">{time(entry.createdAt)}</span>
				{entry.tags.map((t) => (
					<Tag key={t} tag={t} />
				))}
			</div>
			{entry.deleted ? <p className="empty">{entry.deleted.erased ? 'erased' : 'retracted'}</p> : null}
			{entry.body ? (
				<div className="entry-body">
					<RefText text={entry.body} idRefs={props.idRefs} />
				</div>
			) : null}
			<Refs refs={entry.refs} idRefs={props.idRefs} />
			{entry.data ? <DataLine data={entry.data} idRefs={props.idRefs} /> : null}
			{props.children}
		</div>
	)
}

/**
 * A typed payload's scalar fields, compact. Nested objects are left to the raw JSON
 * tooltip. An entry id renders as a link.
 */
function DataLine({ data, idRefs = {} }: { data: Record<string, unknown>; idRefs?: Record<string, string> }) {
	const fields = Object.entries(data).flatMap(([key, value]): [string, string[]][] => {
		if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
			return [[key, [String(value)]]]
		if (Array.isArray(value) && value.every((v) => typeof v !== 'object')) return [[key, value.map(String)]]
		return []
	})
	if (!fields.length) return null
	return (
		<div className="data" title={JSON.stringify(data, null, 2)}>
			{fields.map(([key, values]) => (
				<span key={key}>
					<span className="muted">{key}</span>{' '}
					{values.map((v, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: values are positional and static
						<span key={i}>
							{i > 0 ? ', ' : null}
							{ENTRY_ID.test(v) ? <RefText text={v} idRefs={idRefs} /> : v}
						</span>
					))}
				</span>
			))}
		</div>
	)
}

export function Empty({ what }: { what: string }) {
	return <p className="empty">0 {what}</p>
}

export function Loading({ error }: { error?: string }) {
	return error ? <p className="error">{error}</p> : <p className="muted">loading…</p>
}
