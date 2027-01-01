import type { SubjectId } from '../channel-key.js'
import type { ParticipantNames } from '../participant-names.js'
import { renderRef } from '../refs.js'
import type { Briefing, Channel, ChannelTree, Entry, Participant, StateRecord } from '../store/types.js'

/** One line per entry: `<id>  auth  <time>  alice  sdd.decision  [tags]  first line of body`. */
export function entryLine(entry: Entry, name: ParticipantNames): string {
	const tags = entry.tags.length ? `  [${entry.tags.join(', ')}]` : ''
	const reply = entry.parent ? `  ↳${entry.parent}` : ''
	const firstLine = entry.body.split('\n', 1)[0] ?? ''
	const summary = entry.deleted ? deletedText(entry, name) : firstLine || (entry.data ? JSON.stringify(entry.data) : '')
	return `${entry.id}  ${entry.channel}  ${entry.createdAt}  ${name(entry.author)}  ${entry.type}${tags}${reply}${summary ? `  ${truncate(summary, 100)}` : ''}`
}

export function entryDetail(entry: Entry, name: ParticipantNames): string {
	const lines = [
		`${entry.id}  ${entry.type}  by ${name(entry.author)}`,
		`channel: ${entry.channel}`,
		`recorded: ${entry.createdAt}`,
	]
	if (entry.deleted) lines.push(deletedText(entry, name))
	if (entry.parent) lines.push(`parent: ${entry.parent}  root: ${entry.root}`)
	if (entry.edited) lines.push(`edited: by ${name(entry.edited.by)} at ${entry.edited.at}`)
	if (entry.awaits) lines.push(`awaits: ${entry.awaits.map(name).join(', ')}`)
	if (entry.mentions) lines.push(`mentions: ${entry.mentions.map(name).join(', ')}`)
	if (entry.tags.length) lines.push(`tags: ${entry.tags.join(', ')}`)
	if (entry.refs.length) lines.push(`refs: ${entry.refs.map((ref) => renderRef(ref).markdown).join(', ')}`)
	if (entry.data) lines.push(`data: ${JSON.stringify(entry.data)}`)
	if (entry.body) lines.push('', entry.body)
	return lines.join('\n')
}

function deletedText(entry: Entry, name: ParticipantNames): string {
	const how = entry.deleted?.erased ? 'erased' : 'retracted'
	return `(${how}${entry.deleted?.by ? ` by ${name(entry.deleted.by)}` : ''})`
}

export function channelLine(channel: Channel): string {
	const child = channel.anchor ? '  (child)' : ''
	return `${channel.handle}  ${channel.type}  ${channel.lifecycle}  ${entryCount(channel.stats)}${child}  ${channel.title}`
}

export function stateLine(state: StateRecord, name: ParticipantNames, handle?: string): string {
	const subject = state.participant ? ` → ${name(state.participant)}` : ''
	const value = state.value === undefined ? '' : `  ${truncate(JSON.stringify(state.value), 80)}`
	return `${handle ? `${handle}  ` : ''}${state.key}  ${state.type}  ${state.status}${subject}${value}`
}

export function briefing(brief: Briefing, name: ParticipantNames): string {
	const { channel } = brief
	const lines = [`${channel.handle}  ${channel.type}  ${channel.lifecycle}`, channel.title]
	lines.push(channel.owner ? `address of ${name(channel.owner)}` : 'work channel')
	if (channel.subjects.length) lines.push(`keys: ${channel.subjects.map(subjectText).join(', ')}`)
	if (channel.purpose) lines.push(`purpose: ${channel.purpose}`)
	if (channel.anchor) lines.push(`anchor: ${channel.anchor.entryId}`)
	if (channel.aliases.length) lines.push(`aliases: ${channel.aliases.join(', ')}`)
	lines.push(
		`members: ${channel.members.length ? channel.members.map((m) => `${name(m.participant)} (${m.role}${m.cursor ? `, read ${m.cursor}` : ''})`).join(', ') : 'none'}`,
	)
	if (channel.refs.length) lines.push(`refs: ${channel.refs.map((ref) => renderRef(ref).markdown).join(', ')}`)
	if (channel.conventions.length) lines.push(`conventions: ${channel.conventions.join(', ')}`)
	const unread = channel.stats.unread === undefined ? '' : `, ${channel.stats.unread} unread`
	lines.push(`stats: ${entryCount(channel.stats)}${channel.stats.last ? `, last ${channel.stats.last}` : ''}${unread}`)
	if (brief.states.length) lines.push('open state:', ...brief.states.map((s) => `  ${stateLine(s, name)}`))
	if (brief.pinned.length) lines.push('pinned:', ...brief.pinned.map((e) => `  ${entryLine(e, name)}`))
	if (brief.views.length) lines.push(`views: ${brief.views.map((v) => v.name).join(', ')}`)
	if (brief.children.length)
		lines.push('children:', ...brief.children.map((c) => `  ${c.handle}  ${c.type}  ${c.lifecycle}`))
	return lines.join('\n')
}

export function treeLines(trees: ChannelTree[], depth = 0): string[] {
	return trees.flatMap((tree) => [
		`${'  '.repeat(depth)}${channelLine(tree.channel)}`,
		...treeLines(tree.children, depth + 1),
	])
}

/** `<id>  agent  reviewer  active  registered by <name>`: the listing that says which id is whose. */
export function participantLine(participant: Participant, name: ParticipantNames): string {
	const by = participant.registeredBy ? `  registered by ${name(participant.registeredBy)}` : ''
	return `${participant.id}  ${participant.kind}  ${participant.name}  ${participant.status}${by}`
}

export function subjectText(subject: SubjectId): string {
	return `${subject.store} ${subject.nativeId}`
}

function truncate(text: string, max: number): string {
	return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** A count that stopped at its cap says so. */
function entryCount({ entries, more }: Channel['stats']): string {
	if (more) return `${entries} entries or more`
	return `${entries} ${entries === 1 ? 'entry' : 'entries'}`
}
