---
title: Types
description: "The data model: Participant, Channel, Entry, Member, ChannelTraits, Anchor and the records around them."
---

All of these are exported from `cynapse` as types (`import type { Channel, Entry } from 'cynapse'`) and
are what [`Store`](/cynapse/api/store/) methods accept and return. Timestamps are ISO 8601 strings.

## `Participant`

Anything that reads or writes: an agent, a person, a service. See
[Participants](/cynapse/concepts/participants/).

```ts
type ParticipantKind = 'agent' | 'human' | 'service'

type ParticipantStatus = 'active' | 'retired'

interface Participant {
  id: string                 // minted by DNA when registered; else the name it was given
  kind: ParticipantKind
  name: string               // not unique; resolveAddress matches it among active participants
  status: ParticipantStatus  // asserted by the registering runtime, never measured
  key?: string               // the registration key, such as cyberlegion:role/reviewer
  registeredBy?: string      // the service participant that registered it; itself, for a unit
}
```

An unregistered participant has no `key`, no `registeredBy` and no address channel. It is `active`, and
still resolves by name. It cannot be retired or renamed.

```ts
type NewParticipant = Pick<Participant, 'id' | 'kind' | 'name'>   // what addParticipant takes

interface RegisterParticipantInput {
  key: string                // '<unit>:<rest>', such as cyberlegion:role/reviewer
  kind: ParticipantKind
  name: string
  registeredBy?: string      // the registering unit, a service; omit for a unit registering itself
}

interface RegisteredParticipant { participant: Participant; channel: Channel }

interface ResolvedAddress { participant: Participant; channel?: Channel }   // no channel when unregistered

interface ResolveAddressOptions { kinds?: ParticipantKind[] }

interface ParticipantQuery { status?: ParticipantStatus; registeredBy?: string }
```

## `Channel`

A named, ordered log of entries. See [Channels](/cynapse/concepts/channels/). `SubjectId` is
`{ store, nativeId }`; see [Subject keys](/cynapse/api/#subject-keys).

```ts
type ChannelKind = 'address' | 'work'

interface Channel {
  id: string              // minted by DNA
  handle: string          // the current human-readable name
  kind: ChannelKind       // an address channel has an owner, who is also a member; a work channel has members
  owner?: string          // the participant who triages an address channel; absent on a work channel
  subjects: SubjectId[]   // the subject keys it resolves from, the first one first; may be empty
  aliases: string[]       // handles it used to have; they still resolve
  type: string            // namespaced, defined by the consumer, e.g. 'sdd.mission'
  title: string
  purpose?: string
  anchor?: Anchor         // set on a child channel
  members: Member[]
  refs: string[]          // reference shorthands, e.g. 'gh:spikyuni/cynapse#12'
  traits: ChannelTraits
  lifecycle: string       // 'active', 'paused', 'reconciled', ...; 'deleted' after deleteChannel
  pinned: string[]        // ids of the pinned entries
  conventions: string[]   // names of the conventions that apply, plugin-prefixed
  stats: ChannelStats
  createdAt: string
}
```

### `ChannelTraits`

Behaviour switches stored on the channel. See [Types, tags and traits](/cynapse/concepts/types-tags-traits/).

```ts
interface ChannelTraits {
  membership: 'open' | 'fixed'
  retention?: string
  wake: boolean           // advice to the runtime; cynapse never wakes anyone
  defaultView?: string
}
```

A new channel gets `{ membership: 'open', wake: false }` unless `createChannel` says otherwise.

### `Member`

```ts
interface Member {
  participant: string
  role: string
  cursor?: string         // the last entry this member has read; absent when nothing
}
```

### `Anchor`

The entry in another channel that a child channel branches from.

```ts
interface Anchor {
  channelId: string
  entryId: string
}
```

### `ChannelStats`

```ts
interface ChannelStats {
  entries: number         // entries that were not retracted or erased, counted to 100
  more?: boolean          // there are more than `entries` counts
  last?: string           // the newest entry's id
  lastAt?: string
  unread?: number         // present only when read on behalf of a participant
}
```

### `ChannelTree`

```ts
interface ChannelTree {
  channel: Channel
  children: ChannelTree[]
}
```

## `Entry`

One item in a channel. See [Entries](/cynapse/concepts/entries/).

```ts
interface Entry {
  id: string              // minted by DNA, such as '7f3k9m2q/1042'
  channelId: string
  channel: string         // the channel's current handle
  author: string
  type: string
  tags: string[]          // the current set, sorted
  parent?: string         // the entry it replies to, in any channel
  root?: string           // the first entry of the thread
  refs: string[]
  body: string            // Markdown; '' when empty, retracted or erased, or read metadata-only
  data?: Record<string, unknown>   // typed payload; absent when read metadata-only
  awaits?: string[]       // participants it waits for
  mentions?: string[]     // participants it names
  edited?: { at: string; by: string }    // the body was changed after it was written
  createdAt: string       // when DNA recorded it
  deleted?: { at?: string; by?: string; erased?: boolean }
}
```

A retracted or erased entry carries `deleted`: its `body` is empty, it has no `data`, `refs` or `tags`,
and it keeps its `id`, `author`, `type`, `parent` and `root`. Read it with `entry`, or list it with
`includeDeleted`. A retraction can be undone; `erased` cannot.

### `EraseResult` and `DeletedChannel`

```ts
interface EraseResult {
  entry: Entry
  left: { id: string; role: string | null; field: string | null }[]  // attached and still holding content
  moreLeft: boolean
  copies: { record: string; place: string; at: string }[]  // copies of the store that may still hold it
  copiedFromAnother: boolean
}

interface DeletedChannel {
  channel: Channel
  erased: number          // 0 unless `erase` was asked
  left: EraseResult['left']
  copies: EraseResult['copies']
}
```

## `StateRecord`

What is true on a channel right now: a pending answer, a needs-input, a lease. See
[State and lifecycle](/cynapse/concepts/state-and-lifecycle/).

```ts
type StateStatus = 'open' | 'resolved'

interface StateRecord {
  channelId: string
  key: string             // unique within the channel
  type: string
  status: StateStatus
  participant?: string    // the participant it waits on or is held by
  entryId?: string
  value?: unknown
  updatedAt: string
}
```

## `View` and `ViewFilter`

A saved filter over a channel's entries. See [Views](/cynapse/concepts/views/).

```ts
interface ViewFilter {
  types?: string[]        // exact types, or a prefix ending in '.*' ('sdd.*')
  excludeTypes?: string[]
  tags?: string[]         // an entry matches when it carries any of these
  excludeTags?: string[]  // excluded when it carries any of these now
  authors?: string[]
  excludeAuthors?: string[]
}

interface View {
  channelId: string
  name: string
  filter: ViewFilter
}
```

## `Briefing`

The result of [`brief`](/cynapse/api/store/#channels): everything needed to start work on a channel in
one call.

```ts
interface Briefing {
  channel: Channel
  states: StateRecord[]   // open state records only
  pinned: Entry[]
  views: View[]
  children: Pick<Channel, 'id' | 'handle' | 'type' | 'title' | 'lifecycle'>[]
}
```

## `Changes`

What [`changes`](/cynapse/api/store/#read-state) returns. Pass `token` to the next call.

```ts
interface Changes {
  token: string             // opaque, local to one store; not an order of entries
  channels: ChannelChange[] // ordered by handle
}

interface ChannelChange {
  channelId: string
  handle: string
  last?: string            // the newest entry's id
}
```

## `UnreadCount`

```ts
interface UnreadCount {
  channelId: string
  handle: string
  count: number
  more?: boolean          // counting stopped; there are more
}
```

## Inputs and queries

`CreateChannelInput`, `RegisterAddressInput`, `AppendInput`, `EntryMatch`, `ConditionalAppend`,
`WaitOptions` (`{ as, timeoutMs }`), `SetStateInput`, `ListChannelsQuery`, `EntryQuery`, `SearchQuery` and `StateQuery` are documented with the
methods that take them on the [Store](/cynapse/api/store/) page.
