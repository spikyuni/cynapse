import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runCli } from '../testing/cli.js'
import { removeTemp, tempDir } from '../testing/temp.js'

let home: string

beforeEach(() => {
	home = tempDir('cynapse-agents-')
})

afterEach(() => {
	removeTemp(home)
})

/** One command by one agent, in a process of its own, against the store of `$CYNAPSE_HOME`. */
function agent(name: string) {
	const run = (...args: string[]) => runCli(['--json', ...args], { CYNAPSE_HOME: home, CYNAPSE_PARTICIPANT: name })
	return Object.assign(run, {
		async ok(...args: string[]): Promise<any> {
			const { code, out } = await run(...args)
			expect(`${code} ${out}`).toMatch(/^0 /)
			return JSON.parse(out)
		},
	})
}

describe('two agents in separate processes', () => {
	it('ask, answer, see what is unread, wake on a new message, retract and restore', async () => {
		const alice = agent('alice')
		const bob = agent('bob')

		await alice.ok('channel', 'create', 'work', '--type', 't.work', '--title', 'Work', '--member', 'bob')
		const question = await alice.ok('entry', 'append', 'work', '--type', 't.q', '--body', 'Ship?', '--awaits', 'bob')

		expect((await bob.ok('unread')).items).toEqual([expect.objectContaining({ handle: 'work', count: 1 })])
		expect((await bob.ok('awaiting')).items.map((e: any) => e.id)).toEqual([question.id])

		const waiting = alice.ok('entry', 'wait', question.id, '--timeout', '20')
		const answer = await bob.ok('entry', 'append', 'work', '--type', 't.a', '--body', 'Yes', '--parent', question.id)
		expect(await waiting).toMatchObject({ id: answer.id, author: 'bob', body: 'Yes' })
		expect((await bob.ok('awaiting')).count).toBe(0)
		expect((await alice.ok('unread')).items).toEqual([expect.objectContaining({ handle: 'work', count: 1 })])

		await bob.ok('read', 'work')
		expect((await bob.ok('unread')).count).toBe(0)

		await alice.ok('entry', 'delete', question.id)
		expect(await bob.ok('entry', 'show', question.id)).toMatchObject({ body: '', deleted: { by: 'alice' } })
		await alice.ok('entry', 'restore', question.id)
		expect(await bob.ok('entry', 'show', question.id)).toMatchObject({ body: 'Ship?', awaits: ['bob'] })
	})
})

describe('opening one subject at once', () => {
	it('gives 8 processes one channel', async () => {
		const opened = await Promise.all(
			Array.from({ length: 8 }, (_, i) =>
				agent(`w${i}`).ok(
					'channel',
					'create',
					'gh:acme/app/issues/7',
					'--type',
					't.work',
					'--title',
					'Issue 7',
					'--store',
					'gh',
					'--native-id',
					'I_7',
				),
			),
		)
		expect(new Set(opened.map((channel) => channel.id)).size).toBe(1)
		expect((await agent('w0').ok('channel', 'list')).count).toBe(1)
	})
})
