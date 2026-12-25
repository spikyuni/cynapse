---
title: Store
description: "The Store interface: every method, grouped by area, with parameters and return shapes."
---

`Store` is the contract everything above storage talks to: the CLI, the seed, the viewer, and any tool
you write. It keeps what was said in [DNA](https://github.com/cyberuni/dna). **Code against `Store`,**
which `openStore` returns; the class behind it is internal. Every write the CLI makes goes through it.

Every `Store` method is async: it returns a Promise.

```ts
import { openStore, type Store } from 'cynapse'
```

See [Storage](/cynapse/concepts/storage/) for where the store lives and what DNA does for it.

## Opening a store

### `openStore(options?)` → `Store`

```ts
interface OpenStoreOptions {
  /** The DNA store file; defaults to resolveStorePath(). */
  path?: string
  /** The `dna` program; defaults to `$DNA_PROGRAM`, else `dna` on the PATH. */
  program?: string
}
```

Returns a `Store`, creating the file's directory if needed. Nothing is read or written until the first
call, so a missing or old `dna` program fails there, with `no_dna` or `dna_too_old`.

### `resolveStorePath(env?)` → `string`

The user's own DNA store, found as `dna` finds it: `$DNA_STORE`, else `dna/store.dna` in
`$XDG_DATA_HOME`, which defaults to `~/.local/share`. `env` defaults to `process.env`.

## References

Every parameter that takes a participant (`author`, `owner`, `participant`, `members`, `awaits`,
`mentions`, author filters, `unreadFor` and `as`) takes its id, not its name. An id the store does not know
throws `not_found`; `registerParticipant` is the only way to create one.

Every parameter named `ref` accepts a channel's id, its current handle, or any handle it used to have.
Every parameter named `entryId` accepts an entry id. Ids are minted by DNA, such as `7f3k9m2q/1042`. A
`ref` that matches nothing throws `no channel found for "<ref>"`; the lookup methods `getChannel` and
`entry` return `undefined` instead.

## Writes

The store writes no entry of its own: an entry is something a participant wrote. DNA records who made
each change and when, and [`changes`](#read-state) names the channels that changed.

## Lifecycle

### `close()` → `Promise<void>`

Ends this handle. DNA's service belongs to the store and keeps running until it is idle.

## Participants

| Method | Resolves to | Notes |
| --- | --- | --- |
| `registerParticipant(input: RegisterParticipantInput)` | `RegisteredParticipant` | `{ key, kind, name, registeredBy? }`. Creates or revives the participant of this key and its address channel. DNA mints the id. An active key again is a no-op; another `kind` fails with `id_conflict`. Omit `registeredBy` for a unit registering itself, which must be a `service`. |
| `retireParticipant(id, author)` | `Participant` | Status `retired`. Never deleted. Retiring again is a no-op. Fails for a participant with no address channel. |
| `renameParticipant(id, name, author)` | `Participant` | Renames it and its address handle; the old handle stays as an alias. Fails for a participant with no address channel. |
| `resolveAddress(name, options?: { kinds? })` | `ResolvedAddress` | `{ participant, channel? }`: the one active participant whose id, name, or address handle or alias is exactly `name`. Throws `ambiguous_address` (exit `4`, `details.candidates`) or `unknown_address` (exit `5`). |
| `participants(query?: { status?, registeredBy? })` | `Participant[]` | Ordered by id, for reconciliation. |

## Channels

| Method | Resolves to | Notes |
| --- | --- | --- |
| `createChannel(input: CreateChannelInput)` | `Channel` | See below. |
| `registerAddress(input: RegisterAddressInput)` | `Channel` | An address channel for a subject with no native id, such as a folder. It takes a `CreateChannelInput` without `anchor`, `key`, `subject` and `kind`, and with a required `owner`. cynapse mints a `cynapse` subject key, so each call makes a new channel. |
| `getChannel(ref, options?: { as?: string })` | `Channel \| undefined` | `as` fills `stats.unread` for that participant. |
| `getChannelBySubject(subject: SubjectId)` | `Channel \| undefined` | The channel keyed by this subject, by its first key or an added one. |
| `addSubject(ref, subject, author)` | `Channel` | Adds an alias key, as when the subject moved and its store gave it a new native id. A subject that keys another channel throws `subject_taken`. |
| `setOwner(ref, owner, author)` | `Channel` | Changes an address channel's owner. The new owner becomes a member with role `owner` and the old owner's role changes to `member`. A work channel throws `not_address`. |
| `listChannels(query?: ListChannelsQuery)` | `Channel[]` | Filters: `kind`, `type`, `anchoredIn`, `lifecycle`. Hides deleted channels unless `includeDeleted` is set or `lifecycle` is `deleted`. |
| `children(ref)` | `Channel[]` | Channels anchored directly in this channel. Hides deleted channels. |
| `tree(ref?)` | `ChannelTree[]` | From `ref`, or from every channel with no anchor. Hides deleted channels, except a `ref` you name. |
| `brief(ref, options?: { as?: string })` | `Briefing` | The one-call briefing: channel, open state records, pinned entries, views, children. |
| `renameChannel(ref, handle, author)` | `Channel` | The old handle stays as an alias. A handle owned by another channel throws `handle_taken`. |
| `addMember(ref, participant, role, author)` | `Member` | Re-adding a member updates the role. |
| `addRef(ref, contextRef, author)` | `Channel` | Adds a [reference shorthand](/cynapse/api/refs/) to the channel's `refs`. |
| `pin(entryId, author)` | `Entry` | Pins the entry in its own channel. A retracted or erased entry throws. |
| `setLifecycle(ref, lifecycle, author)` | `Channel` | Moves the channel to a lifecycle state. `deleted` is reserved for `deleteChannel`; any other state restores a deleted channel. |
| `deleteChannel(ref, author, options?: { erase? })` | `DeletedChannel` | Moves the channel to `deleted`, which listings hide. With `erase`, also erases every entry for good. |
| `defineView(ref, name, filter, author)` | `View` | Saves or replaces a named [`ViewFilter`](/cynapse/api/types/#view-and-viewfilter). |
| `views(ref)` | `View[]` | The channel's saved views, ordered by name. |

### `createChannel(input)`

```ts
interface CreateChannelInput {
  handle: string
  type: string
  title: string
  author: string
  purpose?: string
  anchor?: string            // an entry to branch from
  key?: string               // a natural key, such as a DM's participants
  subject?: SubjectId        // takes no anchor or key
  kind?: 'address' | 'work'  // defaults to 'work'; an address channel needs a subject and an owner
  owner?: string             // the owner of an address channel; a work channel takes none
  traits?: Partial<ChannelTraits>
  conventions?: string[]
  lifecycle?: string         // defaults to 'active'
  members?: { participant: string; role?: string }[]  // role defaults to 'member'
  refs?: string[]            // reference shorthands, such as 'gh:org/repo#12'
}
```

A `subject`, `anchor` or `key` makes creation idempotent: a repeat call returns the existing channel. It
throws `id_conflict` when the stored channel differs in `kind` or `owner`, and, for an `anchor` or `key`,
also in handle (the old handles count), `type`, `title` or `traits`. A `subject` channel is shared by every
consumer of the subject, so its handle, type and title are not compared. A repeat adds any new `members`
and `refs` to the existing channel. `traits` defaults to `{ membership: 'open', wake: false }`. A handle
is letters, digits and `. _ / : -`, starts with a letter or digit, must not look like an id, and must not
be taken.

The owner of an address channel is a member of it with role `owner`; listing the owner in `members` too
does not change that.

## Entries

| Method | Resolves to | Notes |
| --- | --- | --- |
| `append(ref, input: AppendInput)` | `Entry` | Idempotent when `input.key` is given. |
| `appendUnless(ref, input: AppendInput, unless: EntryMatch)` | `ConditionalAppend` | Appends only if no entry matches `unless`; for at-most-once writes. |
| `editEntry(entryId, { body }, author)` | `Entry` | Changes the body; the entry then carries `edited`. Refused with `deleted` on a retracted or erased entry, and with `edit_conflict` when another edit got there first. |
| `entry(entryId)` | `Entry \| undefined` | Returns a retracted or erased entry too. |
| `entries(ref, query?: EntryQuery)` | `Entry[]` | In the order recorded. |
| `search(query?: SearchQuery)` | `Entry[]` | Across channels, in the order recorded. Never returns retracted or erased entries. |
| `addTags(entryId, tags, author)` | `Entry` | The entry with its current tags. A retracted or erased entry throws. |
| `removeTags(entryId, tags, author)` | `Entry` | Same, removing. |
| `retractEntry(entryId, author)` | `Entry` | Hides the entry's words and ends the replies it awaits. Again is a no-op. |
| `restoreEntry(entryId, author)` | `Entry` | Undoes a retraction. An erased entry throws `deleted`. |
| `eraseEntry(entryId, author)` | `EraseResult` | Removes the content for good, every version of it, and reports what it could not reach. |

No caller can be verified, so anyone may retract, restore or erase.

### `append(ref, input)`

```ts
interface AppendInput {
  key?: string               // names this one write, so sending it again writes nothing
  author: string
  type: string
  tags?: string[]
  parent?: string            // the entry this replies to, in any channel
  refs?: string[]
  body?: string
  data?: Record<string, unknown>
  awaits?: string[]          // participants this entry waits for an answer from
  mentions?: string[]        // participants this entry names; they follow its thread
}
```

Re-appending a `key` with the same channel, author, type, parent, body, data, tags, refs and mentions
returns the stored entry and writes nothing; the same key with any difference throws `id_conflict`. A
`parent` that was retracted or erased throws `deleted`.

Tags are stored as a sorted set. The `tags` on a returned `Entry` are the *current* set, but the
comparison for a repeated key uses only the tags given at write time.

The reserved tag `cynapse.handled` is checked on every write that adds it, including `append`. See the
[public contract](/cynapse/public-contract/#reserved-tags).

### `appendUnless(ref, input, unless)`

```ts
interface EntryMatch {
  types?: string[]     // exact types, no '.*' prefix
  authors?: string[]
  parent?: string      // only direct replies to this entry
}

type ConditionalAppend =
  | { appended: true; entry: Entry }       // the entry written
  | { appended: false; existing: Entry }   // the earliest entry that matched; nothing written
```

Appends `input` as `append` does, unless an entry in the channel already matches `unless`. The check is
part of the write, so when several writers race (separate processes included), at most one of them lands.
Retracted and erased entries never match. Use it for writes that may happen only once, such as ruling on
a decision:

```ts
const { participant: council } = await store.resolveAddress('council')

await store.appendUnless(
  'truss-auth',
  { author: council.id, type: 'truss.ratify', parent: decision.id },
  { parent: decision.id, types: ['truss.ratify', 'truss.override'] },
)
```

All the given fields must hold. A retry of the write that already landed (the same `input.key`) returns
`appended: true` with that entry, as `append` would.

### `entries(ref, query)`

```ts
interface EntryQuery extends ViewFilter {   // types, excludeTypes, tags, excludeTags, authors, excludeAuthors
  after?: string       // only entries recorded after this one
  limit?: number
  view?: string        // a saved view; its filter is combined with the other options
  unreadFor?: string   // only entries after this participant's cursor, not written by them
  fromSummary?: boolean// start at the latest `cynapse.summary` entry, if any
  metaOnly?: boolean   // no body, no data
  root?: string        // only this thread: the first entry and every reply under it
  includeDeleted?: boolean // include retracted and erased entries, hidden by default
}
```

`types` and `excludeTypes` accept an exact type or a namespace prefix ending in `.*` (`sdd.*`). Within
one list values are alternatives; the lists are ANDed. `excludeTags` drops an entry that carries any of
those tags in its current set, so removing a tag brings the entry back. When a `view` is given, its
`types`, `tags` and `authors` intersect with the query's, and its exclusions add to the query's. A `view` that does not exist throws
`no view named "<name>" on channel <ref>`.

### `search(query)`

```ts
interface SearchQuery extends ViewFilter {
  channels?: string[]   // channel refs; all channels when absent
  limit?: number
  metaOnly?: boolean
}
```

The same filters as `entries`, across channels. `search` has no `includeDeleted`.

### Waiting for a reply

`wait(entryId, { as, timeoutMs })` resolves to the first entry after `entryId` in its thread that `as` did
not write, waiting for one until the timeout, which fails with `timeout`. It is what `cynapse entry wait`
calls.

```ts
const reply = await store.wait(question.id, { as: alice.id, timeoutMs: 60_000 })
```

## Read state

| Method | Resolves to | Notes |
| --- | --- | --- |
| `markRead(ref, participant, entryId?)` | `Member` | Moves the cursor forward to `entryId`; without it, to the channel's newest entry. Never backwards. |
| `unread(participant)` | `UnreadCount[]` | Channels with unread entries, ordered by handle: those the participant is a member of, and those where an entry they [follow](/cynapse/concepts/read-state/#followed-threads) is past their cursor. Their own entries and retracted or erased ones do not count. A count stops at 100, with `more`. |
| `awaiting(participant)` | `Entry[]` | The entries that wait for this participant's answer and have none. |
| `wait(entryId, options: WaitOptions)` | `Entry` | See [Waiting for a reply](#waiting-for-a-reply). |
| `changes(since?)` | `Changes` | The channels written to after the token `since`, ordered by handle, plus a new token. Without `since`, every channel. A token from another store throws `foreign_token`; an unreadable one, `invalid_token`. |

`markRead` works for a participant who is not a member and reports their role as `reader`. See
[Read state](/cynapse/concepts/read-state/). The change token is opaque and local to one store, and it is
not an order of entries. See [Knowing that something arrived](/cynapse/concepts/messaging/#knowing-that-something-arrived).

## State records

| Method | Resolves to | Notes |
| --- | --- | --- |
| `setState(ref, input: SetStateInput, author)` | `StateRecord` | Creates or replaces the record with that `key`. `type: 'lifecycle'` throws; use `setLifecycle`. |
| `states(query?: StateQuery)` | `StateRecord[]` | Filters: `channel`, `type`, `status` (`'open'` or `'resolved'`), `participant`. |

```ts
interface SetStateInput {
  key: string
  type: string
  status: 'open' | 'resolved'
  participant?: string
  entryId?: string
  value?: unknown
}
```

See [State and lifecycle](/cynapse/concepts/state-and-lifecycle/) and the
[`StateRecord`](/cynapse/api/types/#staterecord) type.

## Views

`defineView` and `views` are listed under [Channels](#channels). A view is applied by passing its name as
`EntryQuery.view`. See [Views](/cynapse/concepts/views/).

## Query and result types

`ListChannelsQuery`, `EntryQuery`, `SearchQuery`, `StateQuery`, `ChannelTree`, `Briefing` and
`UnreadCount` are exported types; the data model they return is on the [Types](/cynapse/api/types/) page.
