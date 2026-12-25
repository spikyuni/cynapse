// Channels as a tree, nested through their anchors: initiative → epic → mission, and a
// truss mission → its arbitrations. Each node rolls up its subtree.
import type { Channel, EntryPoint, Store } from './model.ts'

type Rollup = {
	unread: number
	needsInput: number
	pendingAnswers: number
	/** Count of channels in the subtree per lifecycle state. */
	lifecycle: Record<string, number>
}

export type TreeNode = {
	handle: string
	title: string
	type: string
	state: string
	/** The anchor in the parent channel. */
	anchor?: EntryPoint
	unread: number
	needsInput: number
	pendingAnswers: number
	children: TreeNode[]
	rollup: Rollup
}

/** `participant` is absent when the Council is not registered: then nothing waits for it. */
export async function hierarchy(store: Store, participant: string | undefined): Promise<TreeNode[]> {
	const channels = await store.listChannels()
	const byId = new Map(channels.map((s) => [s.id, s]))
	const unread = new Map((participant ? await store.unread(participant) : []).map((u) => [u.channelId, u.count]))
	const open = await store.states({ status: 'open' })
	const countOpen = (channel: Channel, type: string, who?: string) =>
		open.filter((r) => r.channelId === channel.id && r.type === type && (!who || r.participant === who)).length

	const build = (channel: Channel): TreeNode => {
		const children = channels.filter((s) => s.anchor?.channelId === channel.id).map(build)
		const parent = channel.anchor && byId.get(channel.anchor.channelId)
		const own = {
			unread: unread.get(channel.id) ?? 0,
			needsInput: participant ? countOpen(channel, 'needs-input', participant) : 0,
			pendingAnswers: countOpen(channel, 'pending-answers'),
		}
		const rollup: Rollup = { ...own, lifecycle: { [channel.lifecycle]: 1 } }
		for (const child of children) {
			rollup.unread += child.rollup.unread
			rollup.needsInput += child.rollup.needsInput
			rollup.pendingAnswers += child.rollup.pendingAnswers
			for (const [state, n] of Object.entries(child.rollup.lifecycle)) {
				rollup.lifecycle[state] = (rollup.lifecycle[state] ?? 0) + n
			}
		}
		return {
			handle: channel.handle,
			title: channel.title,
			type: channel.type,
			state: channel.lifecycle,
			anchor: parent && channel.anchor ? { handle: parent.handle, entry: channel.anchor.entryId } : undefined,
			...own,
			children,
			rollup,
		}
	}

	return channels.filter((s) => !s.anchor || !byId.has(s.anchor.channelId)).map(build)
}
