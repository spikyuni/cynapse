import type { Command } from 'commander'
import { CynapseError, EXIT_USAGE } from '../cli-error.js'
import { output, printEmpty } from '../output.js'
import type { ParticipantKind, ParticipantStatus } from '../store/types.js'
import { actorId, collect, namesOf, participantId, withStore } from './context.js'
import { participantLine } from './render.js'

const KINDS: readonly ParticipantKind[] = ['agent', 'human', 'service']
const STATUSES: readonly ParticipantStatus[] = ['active', 'retired']

export function registerParticipant(program: Command): void {
	const participant = program.command('participant').description('register, retire, rename and resolve participants')

	participant
		.command('register <key>')
		.description('register a participant under a key namespaced by your registrar; registering again is a no-op')
		.requiredOption('--kind <kind>', 'agent, human or service')
		.requiredOption('--name <name>', 'the name it resolves by; its address handle is made from it')
		.option('--self', 'a registrar registering itself, as a service; otherwise the registrar is --as')
		.action(async (key: string, opts, command: Command) => {
			const kind = parseKind(opts.kind)
			await withStore(command, async (store) => {
				const registeredBy = opts.self ? undefined : await actorId(store, command)
				const registered = await store.registerParticipant({ key, kind, name: opts.name, registeredBy })
				const shown = await namesOf(store)
				output(
					registered,
					() => `registered ${participantLine(registered.participant, shown)}  address ${registered.channel.handle}`,
				)
			})
		})

	participant
		.command('retire <participant>')
		.description('mark a participant retired; it stops resolving and its address channel stays readable')
		.action(async (id: string, _opts, command: Command) => {
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const retired = await store.retireParticipant(await participantId(store, id), author)
				const shown = await namesOf(store)
				output(retired, () => `retired ${participantLine(retired, shown)}`)
			})
		})

	participant
		.command('rename <participant> <name>')
		.description('rename a participant and its address handle; the old handle stays as an alias')
		.action(async (id: string, name: string, _opts, command: Command) => {
			await withStore(command, async (store) => {
				const author = await actorId(store, command)
				const renamed = await store.renameParticipant(await participantId(store, id), name, author)
				const shown = await namesOf(store)
				output(renamed, () => `renamed ${participantLine(renamed, shown)}`)
			})
		})

	participant
		.command('resolve <name>')
		.description(
			'the live participant with this exact id, else the one with this name or address handle; exits 4 when ambiguous, 5 when unknown',
		)
		.option('--kind <kind>', 'only this kind (repeatable)', collect)
		.action(async (name: string, opts, command: Command) => {
			const kinds = ((opts.kind ?? []) as string[]).map(parseKind)
			await withStore(command, async (store) => {
				const resolved = await store.resolveAddress(name, { kinds })
				const shown = await namesOf(store)
				output(
					resolved,
					() =>
						`${participantLine(resolved.participant, shown)}${resolved.channel ? `  address ${resolved.channel.handle}` : ''}`,
				)
			})
		})

	participant
		.command('list')
		.description('list participants, to reconcile what a registrar registered against what it runs')
		.option('--status <status>', 'active or retired')
		.option('--registered-by <participant>', 'only participants this registrar registered')
		.action(async (opts, command: Command) => {
			if (opts.status && !STATUSES.includes(opts.status)) {
				throw new CynapseError('--status must be active or retired', { exitCode: EXIT_USAGE })
			}
			await withStore(command, async (store) => {
				const registeredBy = opts.registeredBy && (await participantId(store, opts.registeredBy))
				const items = await store.participants({ status: opts.status, registeredBy })
				if (!items.length) return printEmpty('participants')
				const shown = await namesOf(store)
				output({ count: items.length, items }, () => items.map((p) => participantLine(p, shown)).join('\n'))
			})
		})
}

function parseKind(value: string): ParticipantKind {
	if (!KINDS.includes(value as ParticipantKind)) {
		throw new CynapseError('--kind must be agent, human or service', { exitCode: EXIT_USAGE })
	}
	return value as ParticipantKind
}
