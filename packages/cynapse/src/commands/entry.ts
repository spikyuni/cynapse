import { type Command, Option } from 'commander'
import { CynapseError, EXIT_USAGE } from '../cli-error.js'
import { output, printEmpty } from '../output.js'
import { renderRef } from '../refs.js'
import type { AppendInput, EntryQuery } from '../store/types.js'
import { actor, collect, parseInteger, parseJson, readBodyFile, withStore } from './context.js'
import { entryDetail, entryLine } from './render.js'

export function registerEntry(program: Command): void {
	const entry = program.command('entry').description('append and read entries')

	appendOptions(
		entry.command('append <channel>').description('append an entry; sending the same --key again is a no-op'),
	).action(async (ref: string, opts, command: Command) => {
		const input = appendInput(opts, command)
		await withStore(command, async (store) => {
			const appended = await store.append(ref, input)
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
		const input = appendInput(opts, command)
		await withStore(command, async (store) => {
			const { participant, channel } = await store.resolveAddress(name)
			if (!channel) {
				throw new CynapseError(`participant ${participant.id} was never registered, so it has no address channel`, {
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
				authors: opts.author,
				excludeAuthors: opts.excludeAuthor,
				view: opts.view,
				root: opts.root,
				metaOnly: Boolean(opts.metaOnly),
				fromSummary: Boolean(opts.fromSummary),
				includeDeleted: Boolean(opts.includeDeleted),
				...(opts.unread ? { unreadFor: actor(command) } : {}),
				...(opts.after ? { after: opts.after } : {}),
				...(opts.limit ? { limit: parseInteger(opts.limit, '--limit') } : {}),
			}
			await withStore(command, async (store) => {
				const entries = await store.entries(ref, query)
				if (!entries.length) return printEmpty(opts.unread ? 'unread entries' : 'entries')
				output({ count: entries.length, items: entries }, () => entries.map(entryLine).join('\n'))
			})
		})

	entry
		.command('show <entry>')
		.description('show one entry with its refs rendered as links')
		.action(async (id: string, _opts, command: Command) => {
			await withStore(command, async (store) => {
				const found = await store.entry(id)
				if (!found) throw new CynapseError(`no entry found for "${id}"`, { code: 'not_found' })
				output({ ...found, links: found.refs.map(renderRef) }, () => entryDetail(found))
			})
		})

	entry
		.command('delete <entry>')
		.alias('retract')
		.description('retract an entry: its words are hidden, its place stays, and `entry restore` undoes it (needs --as)')
		.option('--erase', 'remove the content for good, such as a pasted secret; it cannot be undone')
		.action(async (id: string, opts, command: Command) => {
			const author = actor(command)
			await withStore(command, async (store) => {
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
			const author = actor(command)
			const body = opts.bodyFile ? readBodyFile(opts.bodyFile as string) : (opts.body as string | undefined)
			if (body === undefined) throw new CynapseError('pass --body or --body-file', { exitCode: EXIT_USAGE })
			await withStore(command, async (store) => {
				const edited = await store.editEntry(id, { body }, author)
				output(edited, () => `edited ${edited.id} in ${edited.channel}`)
			})
		})

	entry
		.command('restore <entry>')
		.description('undo a retraction (needs --as)')
		.action(async (id: string, _opts, command: Command) => {
			const author = actor(command)
			await withStore(command, async (store) => {
				const restored = await store.restoreEntry(id, author)
				output(restored, () => `restored ${restored.id} in ${restored.channel}`)
			})
		})

	entry
		.command('wait <entry>')
		.description("wait for the first reply in the entry's thread from someone other than you (needs --as)")
		.requiredOption('--timeout <seconds>', 'give up after this many seconds, exiting 3')
		.action(async (id: string, opts, command: Command) => {
			const waiter = actor(command)
			const seconds = Number(opts.timeout)
			if (!Number.isFinite(seconds) || seconds < 0) {
				throw new CynapseError('--timeout must be a number of seconds', { exitCode: EXIT_USAGE })
			}
			await withStore(command, async (store) => {
				const reply = await store.wait(id, { as: waiter, timeoutMs: seconds * 1000 })
				output(reply, () => entryDetail(reply))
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

function appendInput(opts: Record<string, string | string[] | undefined>, command: Command): AppendInput {
	const author = actor(command)
	return {
		key: (opts.key ?? opts.id) as string | undefined,
		author,
		type: opts.type as string,
		body: opts.bodyFile ? readBodyFile(opts.bodyFile as string) : (opts.body as string | undefined),
		data: opts.data ? parseJson(opts.data as string, '--data') : undefined,
		tags: opts.tag as string[] | undefined,
		refs: opts.ref as string[] | undefined,
		parent: opts.parent as string | undefined,
		awaits: opts.awaits as string[] | undefined,
		mentions: opts.mention as string[] | undefined,
	}
}
