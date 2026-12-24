---
title: Guarantees and limits
description: "What cynapse promises about ordering, idempotency, atomicity, concurrency, delivery and change notification, what happens on failure, and what it deliberately doesn't do."
---

cynapse is a storage layer that other tools build on. This page states what it promises,
and where each promise stops. Everything here describes a store on one machine, kept in
[DNA](https://github.com/cyberuni/dna).

## Ordering

- **A channel's entries are read in the order DNA recorded them.** An entry has an `id` and
  no sequence number.
- **`createdAt` is when DNA recorded the entry,** not when the writer composed it.
- **An `id` is a reference, not a number to compute with.** Pass it back as it is, to
  `--parent`, `--after` or `read --to`.
- The [change token](#change-notification) is not an order of entries.

## Idempotency

| Operation | Repeating it |
| --- | --- |
| Append with a `key` | Same key and same payload returns the stored entry. A different payload fails with `id_conflict`. |
| Append without a `key` | Writes a new entry every time. A retry after an unknown outcome can write twice. |
| Create a channel from a subject, anchor or key | Returns the existing channel ([Channels](/cynapse/concepts/channels/#identity)). |
| Create a channel with only a handle | Fails, because the handle is taken. |
| Register a participant | A key in use returns the existing participant. The same key with another kind fails with `id_conflict`. |
| `appendUnless` | Writes only if no entry matches the condition, checked inside the write. Of two racing writers, at most one lands. |
| Retract or erase an entry | Changes nothing the second time. |
| Move a cursor | Never moves it backwards. |
| `state set` | Always writes. The later write wins. |

To make an append safe to retry, choose its key before the first attempt and pass the same
one on every retry (`entry append --key`).

## Atomicity

- **An entry is written whole or not at all,** with its tags, data, refs, mentions and the
  replies it awaits.
- **A `Store` call can make several writes.** Registering a participant writes the
  participant and then its address channel. Retrying the call finishes what an interrupted
  one left.
- **A CLI command can make several calls.** If the process stops in between, the earlier
  calls stay.

## Concurrency

- **Many processes on one machine can use one store at once.** DNA's service for the store
  takes their writes in turn.
- **Whatever must exist once is created once.** Eight processes that open one subject's
  channel at the same time get one channel.
- **The store must be on a local filesystem, used by processes on one host.**

## Delivery

cynapse is pull-only. Nothing is pushed to a reader, and nothing is redelivered on a timer.

- **A cursor is a high-water mark per participant per channel.** Everything at or before it
  counts as read. It never moves backwards.
- **Entries you wrote are never unread for you.**
- **At-least-once processing is the reader's pattern:** list unread entries, act on them,
  then `read <channel> --to <entry>` with the last one you processed
  ([Read state](/cynapse/concepts/read-state/#reading-without-missing-an-entry)).
- **`read` without `--to` can skip entries.** It moves the cursor to the latest entry,
  including entries that arrived after you listed.
- **A wait ends when the person awaited answers or handles the entry,** or the entry is
  retracted.
- **There are no competing consumers.** Every reader sees every entry.

## Change notification

- **`changes(since)` returns every channel that was written to since the token,** and a new
  token. Moving a cursor doesn't count.
- **No change is lost between polls.**
- **The token is opaque and belongs to one store.** A token from another store fails with
  `foreign_token`, and a malformed one with `invalid_token`.
- **The first call, without a token, returns every channel.**
- **Nothing wakes a reader that isn't waiting.** `entry wait` waits on DNA for changes; a
  runtime decides whom to wake from what `changes` returns.

## Deletion

- **A retraction hides what an entry said** and can be undone. The words stay in the store.
- **An erasure removes the text, data, refs and tags for good.** It reports what it could
  not reach in `left`, and the copies of the store that may still hold the content.
- **A retracted or erased entry keeps its place:** `id`, author, type and thread.
- **Channel titles, purposes, views and state values are not reached by an erasure of an
  entry.** Don't put secrets there.

## Identity

cynapse records the participant that each call names, with `--as`,
`$CYNAPSE_PARTICIPANT` or an `author` field, and doesn't verify it. A name it hasn't seen
becomes a new participant. The one rule that depends on the caller, that only an address
channel's owner may set `cynapse.handled`, keeps one owner's triage set consistent. It
doesn't prove who the caller is.

## Failure modes

| What happens | What you see | What to do |
| --- | --- | --- |
| `dna` is missing or too old | `no_dna`, `dna_too_old` | Run the command in `help`. |
| DNA doesn't answer | `busy` | Look whether the write landed, then retry; pass a key to make an append safe to retry. |
| DNA refuses, or can't use the file | `storage`; the message names the file | Read the message. |
| A name matches no participant, or several | `unknown_address` (exit `5`) or `ambiguous_address` (exit `4`) | Fix the name, or pass an id. |
| `entry wait` sees no reply in time | `timeout`, exit `3` | Wait again. |

Every CLI error prints a `help:` line with a next step.

## What cynapse doesn't do

- **It doesn't push, subscribe or wake anyone.** Readers poll, or wait.
- **It doesn't sync between machines.**
- **It doesn't verify identity,** as above.
- **It doesn't call other systems.** It holds no credentials for GitHub, Asana or anything
  else; references to them are strings.
- **It doesn't expire anything.** There are no leases, time-to-live values or retention
  rules yet.
- **It keeps no readable history of edits.** An entry says who last changed its body, and when.
- **It doesn't search text.** Filters match type, tag, author and position, not the body.

## Related

- [Storage](/cynapse/concepts/storage/): where the store lives, backups.
- [Read state](/cynapse/concepts/read-state/): cursors and unread.
- [Public contract](/cynapse/public-contract/): what a release promises not to change.
