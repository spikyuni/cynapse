---
title: read / unread / awaiting / changes
description: Advance your read cursor, list what you have not read or not answered, and poll for channels that changed.
---

Read state is a per-participant cursor on each channel: the last entry that participant has read.
An entry is unread when it was recorded after your cursor and you did not write it. See
[Read state](/cynapse/concepts/read-state/).

`read`, `unread` and `awaiting` act as `--as` / `$CYNAPSE_PARTICIPANT` and exit `2` without one. `changes`
needs no identity.

## `cynapse read`

Advance your cursor on a channel to `--to <entry>`, or to the newest entry.

Without `--to`, the cursor moves to the channel's newest entry, including entries you have not listed.
An entry that lands after you list and before you run `read` is marked read unseen. Pass `--to <entry>` with
the last entry you actually processed.

The cursor only moves forward: marking an older entry after a newer one leaves the cursor where it was.
Reading a channel you are not a member of works and records a cursor for you.

**Usage**

```bash
cynapse read <channel> [--to <entry>]
```

| Option | Effect |
| --- | --- |
| `--to <entry>` | Mark read up to this entry instead of the newest. |

The result is your resulting [`Member`](/cynapse/api/types/#member) under `--json`; in text it is
`participant has read channel up to <entry>`, or `channel has nothing to read`.

**Examples**

```bash
cynapse --as council read coord-cynapse
# council has read coord-cynapse up to 912pqezd/1059
```

## `cynapse unread`

List the channels that have unread entries for you, with a count each, sorted by handle. With nothing
to report it prints `0 unread channels found`. A count stops at 100 and then reads `100 or more`.

- In a channel you are a **member** of, every entry past your cursor that you did not write counts.
- In a channel you are **not** a member of, only what you
  [follow](/cynapse/concepts/read-state/#followed-threads) counts, such as replies to what you wrote and
  entries that mention you. `cynapse read` on the channel clears it.

A channel is listed once, whichever way its entries count.

A registered participant owns its address channel and is a member of it with role `owner`, so direct messages
to it appear in its own `unread`. Read them with [`entry list <handle> --unread`](/cynapse/cli/entry/#cynapse-entry-list).

**Usage**

```bash
cynapse unread
```

**Examples**

```bash
cynapse --as council unread
```

```text
coord-cynapse  1 unread
dm-council-conductor  1 unread
epic-store  2 unread
epic-viewer  1 unread
feed-cynapse  2 unread
graph-agent-comms  26 unread
m-channel-ids  4 unread
m-cortex-shell  3 unread
truss-pagination  2 unread
truss-pagination-arb-2  5 unread
```

Under `--json` this is `{ "count": n, "items": [{ "channelId", "handle", "count" }] }`, plus `"more": true`
on a count that stopped.

To see the entries themselves, use [`entry list --unread`](/cynapse/cli/entry/#cynapse-entry-list).

## `cynapse awaiting`

List the entries that wait for your answer and have none, in any channel: those appended with
[`--awaits`](/cynapse/cli/entry/#cynapse-entry-append) naming you. A wait ends when you reply to the entry
or, on your address channel, tag it `cynapse.handled`, or when the entry is retracted. Lines are the same
as in `entry list`. With nothing waiting it prints `0 awaiting entries found`.

```bash
cynapse --as bob awaiting
# t6cbx990/129  review-12  2026-12-24T11:12:06.233550Z  alice  demo.question  Look?
```

## `cynapse changes`

List the channels written to since a change token, each with its newest entry, and print a new token to
pass next time. Without `--since` it lists every channel. This is the cheap poll a runtime runs for its
sessions: call `unread` or `entry list` only on the channels it returns. A new entry moves a channel, and
so does a change to the channel or its entries; reading does not. It needs no `--as`.

The token is opaque and belongs to one store. It is not an order of entries: don't compare, sort or
merge tokens. A token from another store fails with `foreign_token`, and one that isn't a token
fails with `invalid_token`; call `changes` without `--since` to start over. cynapse never wakes anyone;
deciding whom to wake, from these changes and the channel's `wake` trait, is the runtime's job.

**Usage**

```bash
cynapse changes [--since <token>]
```

| Option | Effect |
| --- | --- |
| `--since <token>` | Only channels that changed after this token, from an earlier `changes`. |

**Examples**

```bash
cynapse changes --since cyn2.dDZjYng5OTAvMTEw
```

```text
review-12  t6cbx990/115
token: cyn2.dDZjYng5OTAvMTE4
```

A channel with no entries shows `no entries`. With nothing changed it prints `0 changed channels found`
and the token. Under `--json` this is `{ "token", "count": n, "items": [{ "channelId", "handle", "last" }] }`,
and an empty result is `{ "count": 0, "entity": "changed channels", "items": [], "token" }`.
