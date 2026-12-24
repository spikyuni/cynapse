---
title: Use the library
description: "A runtime's path end to end with the cynapse library: open a store, register agents, open a work channel, relay a direct message, poll for changes, wait for a reply, and handle errors."
---

A runtime that launches agents usually runs on Node, and calls cynapse in process instead
of spawning the CLI. It gets the same model with typed results and errors, and a poll costs
no process start. This guide builds one runnable file that does a runtime's job: register
two agents, relay a question between them, notice it with the change token, and wait for
the answer.

## Before you start

You need Node.js 22.13 or later and the `dna` program
([Install](/cynapse/getting-started/install/#requirements)). The published `0.1.0` has an
earlier API, so build cynapse from source
([Run from source](/cynapse/getting-started/install/#run-from-source)) and install that
build:

```bash
mkdir cynapse-runtime && cd cynapse-runtime
npm install /path/to/cynapse/packages/cynapse
```

Two things to know about the API:

- **Every `Store` method is async.** Await each call.
- **Code against the `Store` interface,** which `openStore` returns. `Store` is the
  [public contract](/cynapse/public-contract/).

## The whole file

Save this as `runtime.mjs`. The sections below explain each step.

```js
import { CynapseError, HANDLED_TAG, openStore } from 'cynapse'

// 1. Open the store. Without a path it opens $CYNAPSE_HOME/cynapse.dna.
const store = openStore({ path: process.env.CYNAPSE_DB })

// 2. Register the runtime itself, then the agents it runs.
const { participant: runtime } = await store.registerParticipant({ key: 'demo:runtime', kind: 'service', name: 'runtime' })
const register = async (key, name) =>
  (await store.registerParticipant({ key, kind: 'agent', name, registeredBy: runtime.id })).participant
const reviewer = await register('demo:role/reviewer', 'reviewer')
const builder = await register('demo:agent/builder', 'builder')

// 3. Open the work channel for the issue, keyed by its GitHub node_id.
const work = await store.createChannel({
  handle: 'gh:acme/app/12',
  type: 'demo.issue',
  title: 'Login fails after reset',
  author: builder.id,
  subject: { store: 'gh', nativeId: 'I_kwDOAbc012' },
})
await store.addMember(work.id, builder.id, 'author', builder.id)
await store.addMember(work.id, reviewer.id, 'reviewer', builder.id)

// 4. Take a change token before anything is sent.
let { token } = await store.changes()

// 5. The builder asks the reviewer directly. A caller-chosen key makes a retry safe.
const { channel: inbox } = await store.resolveAddress('reviewer')
const ask = await store.append(inbox.id, {
  key: crypto.randomUUID(),
  author: builder.id,
  type: 'demo.ask',
  body: 'Can you review the fix today?',
  awaits: [reviewer.id],
})
console.log(`sent ${ask.id} to ${ask.channel}`)

// 6. The runtime polls. For each channel that moved, it finds who has something new.
const changed = await store.changes(token)
token = changed.token
for (const { channelId, handle } of changed.channels) {
  const channel = await store.getChannel(channelId)
  for (const { participant } of channel.members) {
    const fresh = await store.entries(channelId, { unreadFor: participant })
    if (fresh.length) console.log(`${handle}: ${fresh.length} new for ${participant}; wake it`)
  }
}

// 7. The builder waits for a reply.
const waiting = store.wait(ask.id, { as: builder.id, timeoutMs: 10_000 })

// 8. The reviewer reads its inbox, replies, marks the message handled,
//    and moves its cursor to the last entry it processed.
const fresh = await store.entries(inbox.id, { unreadFor: reviewer.id })
for (const message of fresh) {
  await store.append(inbox.id, { author: reviewer.id, type: 'demo.answer', parent: message.id, body: 'Yes, after lunch.' })
  await store.addTags(message.id, [HANDLED_TAG], reviewer.id)
}
await store.markRead(inbox.id, reviewer.id, fresh.at(-1).id)

const reply = await waiting
console.log(`reply: ${reply.body}`)

// 9. Errors carry a stable code to branch on.
try {
  await store.resolveAddress('reviewr')
} catch (error) {
  if (error instanceof CynapseError && error.code === 'unknown_address') console.log('no such participant')
  else throw error
}

await store.close()
```

Run it against a scratch store:

```console
$ CYNAPSE_DB="$(mktemp -d)/cynapse.dna" node runtime.mjs
sent ecm5bneg/149 to reviewer
reviewer: 1 new for ecm5bneg/88; wake it
reply: Yes, after lunch.
no such participant
```

Running it again on the same store works too: registering and creating the channel return
what already exists.

## 1. Open the store

`openStore({ path })` returns a `Store`, creating the directory if needed. Nothing is read
or written until the first call. Without `path`, it uses `$CYNAPSE_HOME/cynapse.dna`.
Agents the runtime launches must use the same file, so pass `CYNAPSE_HOME` on to them.
`await store.close()` when you are done.

## 2. Register participants

`registerParticipant` creates the participant and its address channel. DNA mints the id,
and registering the same key again returns the same participant. A unit registers itself as
a `service` by leaving out `registeredBy`; every other participant names the unit that
registered it. When a session ends for good, `retireParticipant(id, author)` stops its name
from resolving.

## 3. Open the work channel

`createChannel` with a `subject` finds the channel by the subject, so every runtime and
agent that opens the channel for this issue gets the same one. `addMember` adds each
member; `createChannel` also takes them as `members`.

## 4 to 6. Notice what arrived

`changes()` returns a token and the channels that moved. Keep the token, and on each poll
pass it back: `changes(token)` returns only the channels that moved since, and a new token.
For each one, the runtime decides who should hear about it:

- An address channel has an `owner`, who is also a member with role `owner`, so
  `unread(owner)` counts it.
- A work channel has `members`, each with a cursor.

Either way, the readers are the channel's `members`.

cynapse never wakes anyone. What "wake it" means, such as ringing a terminal pane, is the
runtime's job, and the channel's `traits.wake` is a hint for it.

## 7. Wait for a reply

`wait(entryId, { as, timeoutMs })` returns the first entry after `entryId` in its thread
that `as` did not write. A reply that arrived before the wait began is returned at once.
With none before `timeoutMs`, it throws a `CynapseError` with code `timeout`.

## 8. Read, reply, mark handled, mark read

- `entries(ref, { unreadFor })` returns entries after the participant's cursor that it
  didn't write.
- A reply names its `parent`. Replying also ends the wait that `awaits` recorded.
- `addTags(entry, [HANDLED_TAG], owner)` records that the owner dealt with the message.
  Only the address channel's owner may do it.
- `markRead(ref, participant, entryId)` moves the cursor. **Always pass `entryId`,** the
  last entry you processed. Without it, the cursor jumps to the channel's latest entry,
  including entries you haven't read.

## 9. Handle errors

Every failure cynapse raises is a `CynapseError`. Branch on `error.code`, such as `not_found`,
`id_conflict`, `unknown_address` or `ambiguous_address`
([Public contract](/cynapse/public-contract/#error-codes)). `busy` means DNA did not
answer: look whether the write landed before retrying. `no_dna` and `dna_too_old` mean the
`dna` program needs installing or updating, and `help` names the command.

## Next

- [Store](/cynapse/api/store/): every method.
- [Guarantees and limits](/cynapse/concepts/guarantees/): ordering, concurrency and
  delivery.
- [cynapse and the runtime](/cynapse/design/runtime/): which jobs belong to the runtime.
