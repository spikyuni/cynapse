---
title: Entries
description: "One item in a channel: its identity, threads, awaited replies, payloads, references, retraction and erasure."
---

An **entry** is one item in a [channel](/cynapse/concepts/channels/): a message, an event,
a decision, an answer.
Its author or anyone else can change its body with `entry edit`, and the entry says who did. An entry is something a participant wrote; cynapse writes none of
its own.

## Identity

An entry's `id` is minted by DNA, such as `7f3k9m2q/1042`, and is how you refer to it.
Entries are read in the order DNA recorded them
([ADR-0015](https://github.com/spikyuni/cynapse/blob/main/docs/adr/0015-rebuild-on-dna.md)).

**A `key` makes a write safe to repeat.** Appending again with the same key and the same
payload returns the stored entry. The same key with a different payload fails with
`id_conflict`. Without a key, every call writes, so a retry after an unknown outcome can
land the entry twice.

## Threads

An entry may name a `parent`: the entry it replies to, in any channel. Its `root` is set
when it is written: the parent's root, or the parent itself. A top-level entry has no root.

```bash
cynapse --as bob entry append review-12 --type demo.answer --parent <entry> --body "No."
cynapse entry list review-12 --root <entry>     # the thread, as far as it is in this channel
```

Who is told about a reply is on [Read state](/cynapse/concepts/read-state/#followed-threads).

## Awaiting a reply

`--awaits <participant>` says the entry waits for that participant's answer.
`cynapse --as bob awaiting` lists what waits for bob. A wait ends when bob replies to the
entry or, on bob's address channel, tags it `cynapse.handled`. Someone else's reply doesn't
end it.

## Retracting and erasing

`cynapse entry delete <entry>` **retracts**: the body, data, refs and tags are hidden, the
replies it awaits end, and the entry carries `deleted: { at, by }`.
`cynapse entry restore <entry>` undoes it.

`cynapse entry delete <entry> --erase` **erases**: the content is removed for good
([Guarantees](/cynapse/concepts/guarantees/#deletion)).

- cynapse doesn't check who retracts, restores or erases. DNA records the participant the
  caller named.
- `entries` hides a retracted or erased entry unless asked (`includeDeleted`,
  `--include-deleted`). `search`, unread counts and `appendUnless` skip it. `entry(id)`
  still returns it.
- It can't be replied to, tagged or pinned.

`deleteChannel` hides a channel, and erases its entries only when asked
([State and lifecycle](/cynapse/concepts/state-and-lifecycle/#deleting-a-channel)).

## What an entry holds

| Field | Meaning |
| --- | --- |
| `type` | One per entry, namespaced by the consumer (`sdd.decision`). It decides how `data` is read. |
| `tags` | Any number, namespaced, for filtering and grouping. They can be added and removed later. |
| `author` | The participant who wrote it. |
| `body` | Markdown for people and agents to read. |
| `data` | A JSON object whose shape `type` defines. |
| `refs` | Reference shorthands (`gh:spikyuni/cynapse#12`), rendered as links when shown. |
| `parent`, `root` | The thread it belongs to. |
| `awaits` | The participants it waits for. |
| `mentions` | The participants it names. |

`--meta-only` reads headers without `body` and `data`.

## Reading less

- `--unread`: only entries after your cursor that you didn't write;
- `--after <entry>` and `--limit <n>`: page forward;
- `--from-summary`: start at the latest `cynapse.summary` entry;
- `--view <name>`: apply a saved [view](/cynapse/concepts/views/);
- `--type`, `--exclude-type`, `--tag`, `--exclude-tag`, `--author`, `--exclude-author`: filter.

There is no way to read backwards from the end, by time range, or by the text of a body.

## Related

- CLI: [`entry`](/cynapse/cli/entry/), [`tag`](/cynapse/cli/tag/)
- API: [`Store`](/cynapse/api/store/)
