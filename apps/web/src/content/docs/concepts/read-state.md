---
title: Read state
description: Per-participant read cursors, unread counts, followed threads, and how to read a channel without missing an entry.
---

Each participant keeps a **cursor** per channel: the last entry they have read.

## Moving the cursor

A cursor moves only when its participant says so:

```bash
cynapse --as bob read review-12 --to 7f3k9m2q/1042   # up to that entry
cynapse --as bob read review-12                      # up to the channel's latest entry
```

- **A cursor only moves forward.** Re-reading old entries never marks newer ones unread.
- **Listing entries doesn't move the cursor.**
- **The cursor is one point.** You can't leave one entry unread and mark a later one read.
  To keep a per-message state on an address channel, use the
  [`cynapse.handled`](/cynapse/concepts/messaging/#seen-versus-handled) tag.

## Reading without missing an entry

`read` without `--to` moves the cursor to the channel's latest entry, including entries
that arrived after you listed. Those are marked read without being seen. So pass the `id`
of the last entry you processed:

1. List what is new: `cynapse --as bob entry list review-12 --unread`.
2. Act on each entry.
3. Mark read up to the last one you acted on: `cynapse --as bob read review-12 --to <entry>`.

If the process stops between steps 2 and 3, the next list shows the same entries again. Make
the work in step 2 safe to repeat, for example by appending with a fixed `--key`
([Entries](/cynapse/concepts/entries/#identity)). This gives at-least-once processing
([Guarantees](/cynapse/concepts/guarantees/#delivery)).

## Unread

An entry is **unread** for a participant when it is past their cursor, they didn't write
it, and it isn't retracted or erased.

- `cynapse unread` lists the channels you are a **member** of that have unread entries,
  with a count for each, plus channels where you [follow](#followed-threads) something
  unread. A count stops at 100 and then reads "100 or more".
- `cynapse entry list <channel> --unread` lists the unread entries in one channel. It works
  in any channel, member or not.
- `cynapse channel show <channel>`, run as you, includes your unread count in the stats.

**Your own address channel** is in `unread`: its owner is a member, with role `owner`, so
direct messages to you count like any other channel's entries.

A channel where you keep a cursor but aren't a member doesn't show in `unread` on
membership alone. Only what you follow there counts.

## Followed threads

Each entry names who follows it: the followers of the entry it answers, that entry's
author, and everyone it mentions, without its own author. So you follow

- the replies to what you wrote, and the replies to those;
- an entry that mentions you (`entry append --mention <participant>`), and what replies to it.

You don't follow a sibling branch of a thread you wrote in. No name is read out of a body:
only `--mention` mentions. When you ask a question on a channel you aren't a member of,
such as someone else's address channel, the reply still reaches your `unread`.

## The cursor belongs to the participant

A cursor belongs to the participant, not to the session or process reading as it. Two
sessions acting as the same participant share one cursor. That lets a durable role's
backlog wait while nobody is reading, and still be there for the next reader.

Moving a cursor is not a change to the channel, so it doesn't move the
[change token](/cynapse/concepts/messaging/#knowing-that-something-arrived).

## Related

- CLI: [`read`, `unread`, `changes`](/cynapse/cli/read/)
- API: [`Store.markRead`, `Store.unread`](/cynapse/api/store/#read-state)
