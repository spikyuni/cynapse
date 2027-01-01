import { type Command, Option } from 'commander'
import { CynapseError, EXIT_USAGE } from '../cli-error.js'
import { output, printEmpty } from '../output.js'
import type { StateStatus } from '../store/types.js'
import { actorId, collect, namesOf, participantId, withStore } from './context.js'
import { entryLine, stateLine } from './render.js'

export function registerRead(program: Command): void {
	program
		.command('read <channel>')
		.description('advance your read cursor (to the newest entry unless --to is given)')
		.option('--to <entry>', 'mark read up to this entry')
		.action(async (ref: string, opts, command: Command) => {
			await withStore(command, async (store) => {
				const participant = await actorId(store, command)
				const member = await store.markRead(ref, participant, opts.to)
				const name = await namesOf(store)
				output(member, () =>
					member.cursor ? `${name(participant)} has read ${ref} up to ${member.cursor}` : `${ref} has nothing to read`,
				)
			})
		})

	program
		.command('unread')
		.description(
			'channels with unread entries: those you are a member of, and replies in threads you wrote in elsewhere',
		)
		.action(async (_opts, command: Command) => {
			await withStore(command, async (store) => {
				const participant = await actorId(store, command)
				const counts = await store.unread(participant)
				if (!counts.length) return printEmpty('unread channels')
				output({ count: counts.length, items: counts }, () =>
					counts.map((c) => `${c.handle}  ${c.count}${c.more ? ' or more' : ''} unread`).join('\n'),
				)
			})
		})

	program
		.command('awaiting')
		.description('entries that wait for your answer and have none (needs --as)')
		.action(async (_opts, command: Command) => {
			await withStore(command, async (store) => {
				const participant = await actorId(store, command)
				const entries = await store.awaiting(participant)
				if (!entries.length) return printEmpty('awaiting entries')
				const name = await namesOf(store)
				output({ count: entries.length, items: entries }, () => entries.map((e) => entryLine(e, name)).join('\n'))
			})
		})
}

export function registerChanges(program: Command): void {
	program
		.command('changes')
		.description('channels that changed since a token; poll with the token it prints')
		.option('--since <token>', 'the token from the last call; every channel when absent')
		.action(async (opts, command: Command) => {
			await withStore(command, async (store) => {
				const { token, channels } = await store.changes(opts.since)
				if (!channels.length) return printEmpty('changed channels', { token })
				output({ token, count: channels.length, items: channels }, () =>
					[...channels.map((c) => `${c.handle}  ${c.last ?? 'no entries'}`), `token: ${token}`].join('\n'),
				)
			})
		})
}

export function registerTag(program: Command): void {
	program
		.command('tag <entry> [tags...]')
		.description('add tags to an entry')
		.option('--remove <tag>', 'remove this tag (repeatable)', collect)
		.action(async (id: string, tags: string[], opts, command: Command) => {
			const remove: string[] = opts.remove ?? []
			if (!tags.length && !remove.length) {
				throw new CynapseError('give tags to add or --remove <tag>', { exitCode: EXIT_USAGE })
			}
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				if (tags.length) await store.addTags(id, tags, author)
				if (remove.length) await store.removeTags(id, remove, author)
				const target = await store.entry(id)
				output(target, () => `${id} tags: ${target?.tags.join(', ') || 'none'}`)
			})
		})
}

const STATUSES: StateStatus[] = ['open', 'resolved']

function parseStatus(value: string): StateStatus {
	if (!STATUSES.includes(value as StateStatus)) {
		throw new CynapseError(`--status must be ${STATUSES.join(' or ')}`, { exitCode: EXIT_USAGE })
	}
	return value as StateStatus
}

export function registerState(program: Command): void {
	const state = program.command('state').description('state records: lifecycle, pending answers, needs-input')

	state
		.command('list')
		.description('list state records')
		.option('--channel <channel>', 'only this channel')
		.option('--type <type>', 'only this type, such as needs-input')
		.option('--status <status>', 'open or resolved')
		.option('--participant <participant>', 'only records waiting on this participant')
		.addOption(new Option('--kind <type>').hideHelp())
		.addOption(new Option('--subject <participant>').hideHelp())
		.action(async (opts, command: Command) => {
			const status = opts.status === undefined ? undefined : parseStatus(opts.status)
			await withStore(command, async (store) => {
				const given = opts.participant ?? opts.subject
				const records = await store.states({
					channel: opts.channel,
					type: opts.type ?? opts.kind,
					status,
					participant: given === undefined ? undefined : await participantId(store, given),
				})
				if (!records.length) return printEmpty('state records')
				const channels = await store.listChannels({ includeDeleted: true })
				const handles = new Map(channels.map((c) => [c.id, c.handle]))
				const name = await namesOf(store)
				output({ count: records.length, items: records }, () =>
					records.map((r) => stateLine(r, name, handles.get(r.channelId))).join('\n'),
				)
			})
		})

	state
		.command('set <channel> <key>')
		.description('set a state record')
		.option('--type <type>', 'such as needs-input, pending-answers, lease')
		.requiredOption('--status <status>', 'open or resolved')
		.option('--participant <participant>', 'the participant it waits on or is held by')
		.option('--entry <entry>', 'the entry it is about')
		.option('--value <json>', 'any JSON value')
		.addOption(new Option('--kind <type>').hideHelp())
		.addOption(new Option('--subject <participant>').hideHelp())
		.action(async (ref: string, key: string, opts, command: Command) => {
			const status = parseStatus(opts.status)
			const type: string | undefined = opts.type ?? opts.kind
			if (!type) throw new CynapseError("required option '--type <type>' not specified", { exitCode: EXIT_USAGE })
			let value: unknown
			if (opts.value !== undefined) {
				try {
					value = JSON.parse(opts.value)
				} catch (error) {
					throw new CynapseError('--value is not valid JSON', { exitCode: EXIT_USAGE, cause: error })
				}
			}
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const given = opts.participant ?? opts.subject
				const participant = given === undefined ? undefined : await participantId(store, given)
				const record = await store.setState(ref, { key, type, status, participant, entryId: opts.entry, value }, author)
				const name = await namesOf(store)
				output(record, () => stateLine(record, name, ref))
			})
		})

	state
		.command('lifecycle <channel> <state>')
		.description('move a channel to a lifecycle state, such as reconciled')
		.action(async (ref: string, lifecycle: string, _opts, command: Command) => {
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const channel = await store.setLifecycle(ref, lifecycle, author)
				output(channel, () => `${channel.handle} is now ${lifecycle}`)
			})
		})
}
