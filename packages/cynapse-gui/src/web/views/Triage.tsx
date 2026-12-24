import { useCallback, useMemo, useState } from 'react'
import { short } from '../../core/ids.ts'
import type { NoReader } from '../../core/participants.ts'
import type { Triage as TriageData } from '../../core/triage.ts'
import { Empty, EntryLink, Link, Loading, RefText, TypeChip, time } from '../components.tsx'
import { navigate, post, useApi, useKeys, useListNav, useName } from '../data.ts'
import type { Route } from '../route.ts'

type Item = { key: string; route: Route }

export function AnswerBox(props: {
	channel: string
	/** What is answered: a needs-input record, or an entry that awaits the Council. */
	asked: { key: string } | { entry: string }
	options?: string[]
	onDone: () => void
}) {
	const [body, setBody] = useState('')
	const [error, setError] = useState<string>()
	const submit = async (choice?: string) => {
		try {
			await post('/api/answer', { channel: props.channel, ...props.asked, body: body.trim() || choice, choice })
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
				placeholder="Answer as the Council… (Ctrl+Enter to send, Esc to cancel)"
				onChange={(e) => setBody(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === 'Escape') props.onDone()
					if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit()
				}}
			/>
			<div className="row">
				{props.options?.map((option) => (
					<button key={option} type="button" className="option" onClick={() => void submit(option)}>
						choose <strong>{option}</strong>
					</button>
				))}
				<button type="submit" disabled={!body.trim()}>
					Send answer
				</button>
				<button type="button" onClick={props.onDone}>
					Cancel
				</button>
				{error ? <span className="error">{error}</span> : null}
			</div>
		</form>
	)
}

export function Triage() {
	const name = useName()
	const { data, error } = useApi<TriageData & { noReader?: NoReader }>('/api/triage')
	const [answering, setAnswering] = useState<string>()
	const items: Item[] = useMemo(
		() =>
			data
				? [
						...data.needsInput.map((n) => ({
							key: `n:${n.handle}:${n.key ?? n.entry}`,
							route: { view: 'channel', handle: n.handle, entry: n.entry } as Route,
						})),
						...data.arbitrations.map((a) => ({
							key: `a:${a.handle}`,
							route: { view: 'channel', handle: a.handle } as Route,
						})),
						...data.unread.map((u) => ({
							key: `u:${u.handle}`,
							route: { view: 'channel', handle: u.handle } as Route,
						})),
					]
				: [],
		[data],
	)
	const open = useCallback((i: number) => items[i] && navigate(items[i].route), [items])
	const [index] = useListNav(items.length, open)
	const selected = items[index]?.key
	useKeys(
		useMemo(
			() => ({
				a: () => selected?.startsWith('n:') && setAnswering(selected),
			}),
			[selected],
		),
	)

	if (!data) return <Loading error={error} />
	const total = data.needsInput.length + data.arbitrations.length
	const missing = data.noReader
	const heading = missing
		? `nobody is registered as ${missing.name}`
		: total
			? `${total} need your hands`
			: 'nothing needs your hands'
	return (
		<div className="view">
			<h1>
				Triage <span className="muted">— {heading}</span>
			</h1>

			{missing ? (
				<div className="card alert">
					<p>
						Nobody is registered as <strong>{missing.name}</strong>, so what needs their input and what they have not
						read cannot be listed. Register them:
					</p>
					<pre>{missing.commands.join('\n')}</pre>
					<p>
						<Link to="/tree">Hierarchy</Link> and <Link to="/search">Search</Link> work without a reader.
					</p>
				</div>
			) : null}

			<section hidden={!!missing}>
				<h2>Needs your input</h2>
				{data.needsInput.length === 0 ? <Empty what="needs-input for the Council" /> : null}
				{data.needsInput.map((n) => {
					const key = `n:${n.handle}:${n.key ?? n.entry}`
					return (
						<div key={key} className="card alert" data-selected={selected === key}>
							<div className="entry-head">
								<Link className="seq" to={{ view: 'channel', handle: n.handle, entry: n.entry }} title={n.entry}>
									{n.handle}
									{short(n.entry)}
								</Link>
								<span className="author">{name(n.author)}</span>
								<TypeChip type={n.type} />
								<span className="muted grow">{time(n.createdAt)}</span>
								<span className="muted">{n.title}</span>
							</div>
							<div className="entry-body">
								<RefText text={n.body} />
							</div>
							{n.question ? (
								<div className="question">
									<strong>{n.question}</strong>
									{n.options?.map((o) => (
										<span key={o} className="pill">
											{o}
										</span>
									))}
								</div>
							) : null}
							{answering === key ? (
								<AnswerBox
									channel={n.handle}
									asked={n.key === undefined ? { entry: n.entry } : { key: n.key }}
									options={n.options}
									onDone={() => setAnswering(undefined)}
								/>
							) : (
								<button type="button" className="inline" onClick={() => setAnswering(key)}>
									<kbd>a</kbd> answer
								</button>
							)}
						</div>
					)
				})}
			</section>

			<section>
				<h2>Pending arbitrations</h2>
				{data.arbitrations.length === 0 ? <Empty what="pending arbitrations" /> : null}
				{data.arbitrations.map((a) => (
					<div key={a.handle} className="card" data-selected={selected === `a:${a.handle}`}>
						<div className="entry-head">
							<Link className="seq" to={{ view: 'channel', handle: a.handle }}>
								{a.handle}
							</Link>
							<span className="grow">{a.title}</span>
							<span className={`pill state-${a.state}`}>{a.state}</span>
							{a.anchor ? (
								<span className="muted">
									anchored at <EntryLink handle={a.anchor.handle} id={a.anchor.entry} />
								</span>
							) : null}
						</div>
						<div className="entry-body">
							{a.waiting.length ? (
								<>
									waiting on{' '}
									{a.waiting.map((w) => (
										<span key={w} className="pill warn">
											{w}
										</span>
									))}
								</>
							) : (
								<span className="muted">every answer is in</span>
							)}{' '}
							{a.split ? <span className="pill alert">answers split</span> : null}
						</div>
					</div>
				))}
			</section>

			<section hidden={!!missing}>
				<h2>Unread</h2>
				{data.unread.length === 0 ? <Empty what="unread channels" /> : null}
				<div className="table">
					{data.unread.map((u) => (
						<div key={u.handle} className="tr" data-selected={selected === `u:${u.handle}`}>
							<Link className="seq" to={{ view: 'channel', handle: u.handle }}>
								{u.handle}
							</Link>
							<span className="grow">{u.title}</span>
							<TypeChip type={u.type} />
							<span className="count">
								{u.count}
								{u.more ? '+' : ''}
							</span>
						</div>
					))}
				</div>
			</section>
		</div>
	)
}
