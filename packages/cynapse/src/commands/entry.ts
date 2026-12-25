import { type Command, Option } from 'commander'
import { CynapseError, EXIT_USAGE } from '../cli-error.js'
import { output, printEmpty } from '../output.js'
import { renderRef } from '../refs.js'
import type { AppendInput, EntryQuery, Store } from '../store/types.js'
import {
	actorId,
	collect,
	namesOf,
	parseInteger,
	parseJson,
	participantIds,
	readBodyFile,
	withStore,
} from './context.js'
import { entryDetail, entryLine } from './render.js'

export function registerEntry(program: Command): void {
	const entry = program.command('entry').description('append and read entries')

	appendOptions(
		entry.command('append <channel>').description('append an entry; sending the same --key again is a no-op'),
	).action(async (ref: string, opts, command: Command) => {
		await withStore(command, async (store) => {
			const appended = await store.append(ref, await appendInput(store, opts, command))
			output(appended, () => `appended ${appended.id} to ${appended.channel}`)
		})
	})

	appendOptions(
		entry
			.command('send <name>')
			.description(
				"append to a participant's address channel, resolving the exact name among active participants; never creates one",
			),
	).action(async (name: string, opts, command: Command) => {
		await withStore(command, async (store) => {
			const input = await appendInput(store, opts, command)
			const { participant, channel } = await store.resolveAddress(name)
			if (!channel) {
				throw new CynapseError(`participant ${participant.id} has no address channel; register its key again`, {
					code: 'invalid_input',
				})
			}
			const sent = await store.append(channel.id, input)
			output(sent, () => `sent ${sent.id} to ${sent.channel}`)
		})
	})

	entry
		.command('list <channel>')
		.description('list entries in the order they were recorded')
		.option('--unread', 'only entries after your cursor that you did not write (needs --as)')
		.option('--meta-only', 'headers only: no body, no data')
		.option('--from-summary', 'start at the latest cynapse.summary entry')
		.option('--type <type>', 'only this type or prefix.* (repeatable)', collect)
		.option('--exclude-type <type>', 'exclude this type or prefix.* (repeatable)', collect)
		.option('--tag <tag>', 'only entries with this tag (repeatable)', collect)
		.option('--exclude-tag <tag>', 'exclude entries that carry this tag now (repeatable)', collect)
		.option('--author <participant>', 'only entries by this author (repeatable)', collect)
		.option('--exclude-author <participant>', 'exclude entries by this author (repeatable)', collect)
		.option('--view <name>', 'apply a saved view, such as distilled')
		.option('--root <entry>', 'only this thread')
		.option('--after <entry>', 'only entries recorded after this one')
		.option('--include-deleted', 'include retracted and erased entries')
		.option('--limit <n>', 'at most this many entries')
		.action(async (ref: string, opts, command: Command) => {
			const query: EntryQuery = {
				types: opts.type,
				excludeTypes: opts.excludeType,
				tags: opts.tag,
				excludeTags: opts.excludeTag,
				view: opts.view,
				root: opts.root,
				metaOnly: Boolean(opts.metaOnly),
				fromSummary: Boolean(opts.fromSummary),
				includeDeleted: Boolean(opts.includeDeleted),
				...(opts.after ? { after: opts.after } : {}),
				...(opts.limit ? { limit: parseInteger(opts.limit, '--limit') } : {}),
			}
			await withStore(command, async (store) => {
				const entries = await store.entries(ref, {
					...query,
					authors: await participantIds(store, opts.author),
					excludeAuthors: await participantIds(store, opts.excludeAuthor),
					...(opts.unread ? { unreadFor: await actorId(store, command) } : {}),
				})
				if (!entries.length) return printEmpty(opts.unread ? 'unread entries' : 'entries')
				const name = await namesOf(store)
				output({ count: entries.length, items: entries }, () => entries.map((e) => entryLine(e, name)).join('\n'))
			})
		})

	entry
		.command('show <entry>')
		.description('show one entry with its refs rendered as links')
		.action(async (id: string, _opts, command: Command) => {
			await withStore(command, async (store) => {
				const found = await store.entry(id)
				if (!found) throw new CynapseError(`no entry found for "${id}"`, { code: 'not_found' })
				const name = await namesOf(store)
				output({ ...found, links: found.refs.map(renderRef) }, () => entryDetail(found, name))
			})
		})

	entry
		.command('delete <entry>')
		.alias('retract')
		.description('retract an entry: its words are hidden, its place stays, and `entry restore` undoes it (needs --as)')
		.option('--erase', 'remove the content for good, such as a pasted secret; it cannot be undone')
		.action(async (id: string, opts, command: Command) => {
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				if (!opts.erase) {
					const retracted = await store.retractEntry(id, author)
					return output(retracted, () => `retracted ${retracted.id} in ${retracted.channel}`)
				}
				const erased = await store.eraseEntry(id, author)
				output(erased, () =>
					[
						`erased ${erased.entry.id} in ${erased.entry.channel}`,
						...erased.left.map((l) => `still holds content: ${l.id}  ${l.role ?? ''} ${l.field ?? ''}`.trimEnd()),
						...(erased.moreLeft ? ['more still holds content'] : []),
						...erased.copies.map((c) => `a copy may still hold it: ${c.place}  ${c.at}`),
						...(erased.copiedFromAnother ? ['the store this one was copied from may still hold it'] : []),
					].join('\n'),
				)
			})
		})

	entry
		.command('edit <entry>')
		.description('change the body of an entry (needs --as)')
		.option('--body <text>', 'the new Markdown body')
		.option('--body-file <path>', 'read the body from a file, or - for stdin')
		.action(async (id: string, opts, command: Command) => {
			const body = opts.bodyFile ? readBodyFile(opts.bodyFile as string) : (opts.body as string | undefined)
			if (body === undefined) throw new CynapseError('pass --body or --body-file', { exitCode: EXIT_USAGE })
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const edited = await store.editEntry(id, { body }, author)
				output(edited, () => `edited ${edited.id} in ${edited.channel}`)
			})
		})

	entry
		.command('restore <entry>')
		.description('undo a retraction (needs --as)')
		.action(async (id: string, _opts, command: Command) => {
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const restored = await store.restoreEntry(id, author)
				output(restored, () => `restored ${restored.id} in ${restored.channel}`)
			})
		})

	entry
		.command('wait <entry>')
		.description("wait for the first reply in the entry's thread from someone other than you (needs --as)")
		.requiredOption('--timeout <seconds>', 'give up after this many seconds, exiting 3')
		.action(async (id: string, opts, command: Command) => {
			const seconds = Number(opts.timeout)
			if (!Number.isFinite(seconds) || seconds < 0) {
				throw new CynapseError('--timeout must be a number of seconds', { exitCode: EXIT_USAGE })
			}
			await withStore(command, async (store) => {
				const waiter = await actorId(store, command)
				const reply = await store.wait(id, { as: waiter, timeoutMs: seconds * 1000 })
				const name = await namesOf(store)
				output(reply, () => entryDetail(reply, name))
			})
		})
}

/** The options `entry append` and `entry send` share. */
function appendOptions(command: Command): Command {
	return command
		.requiredOption('--type <type>', 'namespaced entry type, such as sdd.decision')
		.option('--body <text>', 'Markdown body')
		.option('--body-file <path>', 'read the body from a file, or - for stdin')
		.option('--data <json>', 'typed payload as a JSON object')
		.option('--tag <tag>', 'namespaced tag (repeatable)', collect)
		.option('--ref <ref>', 'reference shorthand such as gh:org/repo#12 (repeatable)', collect)
		.option('--parent <entry>', 'the entry this replies to, in any channel')
		.option('--awaits <participant>', 'wait for an answer from this participant (repeatable)', collect)
		.option('--mention <participant>', 'name a participant, who then follows the thread (repeatable)', collect)
		.option('--key <key>', 'a key for this write, so sending it again writes nothing')
		.addOption(new Option('--id <key>').hideHelp())
}

async function appendInput(
	store: Store,
	opts: Record<string, string | string[] | undefined>,
	command: Command,
): Promise<AppendInput> {
	const author = await actorId(store, command)
	return {
		key: (opts.key ?? opts.id) as string | undefined,
		author,
		type: opts.type as string,
		body: opts.bodyFile ? readBodyFile(opts.bodyFile as string) : (opts.body as string | undefined),
		data: opts.data ? parseJson(opts.data as string, '--data') : undefined,
		tags: opts.tag as string[] | undefined,
		refs: opts.ref as string[] | undefined,
		parent: opts.parent as string | undefined,
		awaits: await participantIds(store, opts.awaits as string[] | undefined),
		mentions: await participantIds(store, opts.mention as string[] | undefined),
	}
}
