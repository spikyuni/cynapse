import { type Command, Option } from 'commander'
import type { SubjectId } from '../channel-key.js'
import { CynapseError, EXIT_USAGE } from '../cli-error.js'
import { output, printEmpty } from '../output.js'
import type { ChannelKind } from '../store/types.js'
import { actorId, collect, namesOf, optionalActor, participantId, participantIds, withStore } from './context.js'
import { briefing, channelLine, subjectText, treeLines } from './render.js'

export function registerChannel(program: Command): void {
	const channel = program.command('channel').description('create and inspect channels')

	channel
		.command('create <handle>')
		.description('create a channel (idempotent for --store/--native-id, --anchor and --key)')
		.requiredOption('--type <type>', 'namespaced channel type, such as sdd.mission')
		.requiredOption('--title <title>', 'title')
		.option('--purpose <text>', 'what the channel is for')
		.option('--anchor <entry>', 'branch from this entry in a parent channel (its id)')
		.option('--key <key>', 'natural key; creating it again returns the channel')
		.option('--store <store>', "the subject's store, such as gh; needs --native-id")
		.option(
			'--native-id <id>',
			"the subject's id in its store, such as a GitHub node_id; creating it again returns the channel",
		)
		.option('--kind <kind>', 'address or work (default work); an address without --store gets a minted key')
		.option('--owner <participant>', 'the owner of an address channel')
		.option('--member <participant:role>', 'add a member (repeatable)', collect)
		.option('--ref <ref>', 'add a reference, such as gh:org/repo#12 (repeatable)', collect)
		.addOption(new Option('--context <ref>').argParser(collect).hideHelp())
		.option('--convention <name>', 'a convention that applies (repeatable)', collect)
		.option('--membership <kind>', 'open or fixed')
		.option('--wake', 'wake members when an entry lands')
		.action(async (handle: string, opts, command: Command) => {
			if (opts.membership && opts.membership !== 'open' && opts.membership !== 'fixed') {
				throw new CynapseError('--membership must be open or fixed', { exitCode: EXIT_USAGE })
			}
			const kind = parseKind(opts.kind)
			const subject = opts.store || opts.nativeId ? parseSubject(opts) : undefined
			if (kind === 'address' && !opts.owner) {
				throw new CynapseError('--kind address needs --owner', { exitCode: EXIT_USAGE })
			}
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const owner = opts.owner === undefined ? undefined : await participantId(store, opts.owner)
				const members = await Promise.all(
					((opts.member ?? []) as string[]).map(async (member) => {
						const [participant = '', role = 'member'] = member.split(':')
						return { participant: await participantId(store, participant), role }
					}),
				)
				const input = {
					handle,
					type: opts.type,
					title: opts.title,
					author,
					purpose: opts.purpose,
					conventions: opts.convention,
					traits: {
						...(opts.membership ? { membership: opts.membership } : {}),
						...(opts.wake ? { wake: true } : {}),
					},
					members,
					refs: opts.ref ?? opts.context,
				}
				const created =
					kind === 'address' && !subject && !opts.anchor && !opts.key
						? await store.registerAddress({ ...input, owner: owner as string })
						: await store.createChannel({
								...input,
								anchor: opts.anchor,
								key: opts.key,
								subject,
								kind,
								owner,
							})
				output(created, () => `created ${channelLine(created)}`)
			})
		})

	channel
		.command('show <channel>')
		.description("the agent's briefing: purpose, members, refs, state, pinned, conventions, stats")
		.action(async (ref: string, _opts, command: Command) => {
			await withStore(command, async (store) => {
				const as = optionalActor(command)
				const brief = await store.brief(ref, { as: as === undefined ? undefined : await participantId(store, as) })
				const name = await namesOf(store)
				output(brief, () => briefing(brief, name))
			})
		})

	channel
		.command('list')
		.description('list channels')
		.option('--kind <kind>', 'only address or only work channels')
		.option('--type <type>', 'only this channel type')
		.option('--anchored-in <channel>', 'only channels anchored in this channel')
		.option('--lifecycle <state>', 'only this lifecycle state')
		.addOption(new Option('--parent <channel>').hideHelp())
		.addOption(new Option('--state <state>').hideHelp())
		.option('--include-deleted', 'include deleted channels, hidden by default')
		.action(async (opts, command: Command) => {
			await withStore(command, async (store) => {
				const channels = await store.listChannels({
					kind: parseKind(opts.kind),
					type: opts.type,
					anchoredIn: opts.anchoredIn ?? opts.parent,
					lifecycle: opts.lifecycle ?? opts.state,
					includeDeleted: Boolean(opts.includeDeleted),
				})
				if (!channels.length) return printEmpty('channels')
				output({ count: channels.length, items: channels }, () => channels.map(channelLine).join('\n'))
			})
		})

	channel
		.command('tree [channel]')
		.description('channels and the child channels anchored in them')
		.action(async (ref: string | undefined, _opts, command: Command) => {
			await withStore(command, async (store) => {
				const trees = await store.tree(ref)
				if (!trees.length) return printEmpty('channels')
				output(trees, () => treeLines(trees).join('\n'))
			})
		})

	channel
		.command('delete <channel>')
		.description('hide the channel; `state lifecycle <channel> active` restores it (needs --as)')
		.option('--erase', 'also erase every entry for good')
		.action(async (ref: string, opts, command: Command) => {
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const deleted = await store.deleteChannel(ref, author, { erase: Boolean(opts.erase) })
				const erased = `, erasing ${deleted.erased} ${deleted.erased === 1 ? 'entry' : 'entries'}`
				output(deleted, () => `deleted ${deleted.channel.handle}${opts.erase ? erased : ''}`)
			})
		})

	channel
		.command('rename <channel> <handle>')
		.description('rename a channel; the old handle stays as an alias')
		.action(async (ref: string, handle: string, _opts, command: Command) => {
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const renamed = await store.renameChannel(ref, handle, author)
				output(renamed, () => `renamed to ${renamed.handle} (aliases: ${renamed.aliases.join(', ')})`)
			})
		})

	channel
		.command('resolve')
		.description("find the channel keyed by a subject's store and native id, including an alias key")
		.requiredOption('--store <store>', "the subject's store, such as gh")
		.requiredOption('--native-id <id>', "the subject's id in its store")
		.action(async (opts, command: Command) => {
			const subject = parseSubject(opts)
			await withStore(command, async (store) => {
				const found = await store.getChannelBySubject(subject)
				if (!found) {
					throw new CynapseError(`no channel keyed by ${subject.store} ${subject.nativeId}`, { code: 'not_found' })
				}
				output(found, () => channelLine(found))
			})
		})

	channel
		.command('add-key <channel>')
		.description('add an alias key, as when the subject moved and its store gave it a new native id')
		.requiredOption('--store <store>', "the subject's store, such as gh")
		.requiredOption('--native-id <id>', "the subject's new id in its store")
		.action(async (ref: string, opts, command: Command) => {
			const subject = parseSubject(opts)
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const updated = await store.addSubject(ref, subject, author)
				output(updated, () => `${updated.handle} keys: ${updated.subjects.map(subjectText).join(', ')}`)
			})
		})

	channel
		.command('owner <channel> <participant>')
		.description("change an address channel's owner")
		.action(async (ref: string, owner: string, _opts, command: Command) => {
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const to = await participantId(store, owner)
				const updated = await store.setOwner(ref, to, author)
				const name = await namesOf(store)
				output(updated, () => `${updated.handle} is now owned by ${name(to)}`)
			})
		})

	channel
		.command('pin <entry>')
		.description('pin an entry in its channel')
		.action(async (ref: string, _opts, command: Command) => {
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const pinned = await store.pin(ref, author)
				output(pinned, () => `pinned ${pinned.id} in ${pinned.channel}`)
			})
		})

	channel
		.command('view <channel> <name>')
		.description('save a filter as a named view, such as distilled')
		.option('--type <type>', 'include this type or prefix.* (repeatable)', collect)
		.option('--exclude-type <type>', 'exclude this type or prefix.* (repeatable)', collect)
		.option('--tag <tag>', 'include entries with this tag (repeatable)', collect)
		.option('--exclude-tag <tag>', 'exclude entries that carry this tag now (repeatable)', collect)
		.option('--author <participant>', 'include entries by this author (repeatable)', collect)
		.option('--exclude-author <participant>', 'exclude entries by this author (repeatable)', collect)
		.action(async (ref: string, name: string, opts, command: Command) => {
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const authors = await participantIds(store, opts.author)
				const excludeAuthors = await participantIds(store, opts.excludeAuthor)
				const filter = {
					...(opts.type ? { types: opts.type } : {}),
					...(opts.excludeType ? { excludeTypes: opts.excludeType } : {}),
					...(opts.tag ? { tags: opts.tag } : {}),
					...(authors ? { authors } : {}),
					...(opts.excludeTag ? { excludeTags: opts.excludeTag } : {}),
					...(excludeAuthors ? { excludeAuthors } : {}),
				}
				const view = await store.defineView(ref, name, filter, author)
				output(view, () => `view ${name} saved on ${ref}`)
			})
		})
}

function parseKind(kind: string | undefined): ChannelKind | undefined {
	if (kind === undefined || kind === 'address' || kind === 'work') return kind
	throw new CynapseError('--kind must be address or work', { exitCode: EXIT_USAGE })
}

function parseSubject(opts: { store?: string; nativeId?: string }): SubjectId {
	if (!opts.store || !opts.nativeId) {
		throw new CynapseError('--store and --native-id go together', { exitCode: EXIT_USAGE })
	}
	return { store: opts.store, nativeId: opts.nativeId }
}
