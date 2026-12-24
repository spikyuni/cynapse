---
title: entry
description: Append entries to a channel, list them with filters, and show one.
---

An [entry](/cynapse/concepts/entries/) is an item in a channel. DNA mints its id when it is written, and
entries are read in the order recorded. `<entry>` arguments take an entry id.

## `cynapse entry append`

Append one entry to a channel, authored by `--as` / `$CYNAPSE_PARTICIPANT`. The result names the
entry's id and its channel.

Appending is idempotent when you supply `--key`: a retry with the same key and the same payload (channel,
author, type, parent, body, data, tags, refs, mentions) returns the stored entry and writes nothing. The
same key with a *different* payload fails with an `id_conflict` error, since silently returning the old
entry would hide the collision. Without `--key`, every call writes.

A `--parent` reply may answer an entry in any channel, but not a retracted or erased one; that fails with
exit `1`. The entry records the parent and the root of its thread, which
[`entry list --root`](#cynapse-entry-list) can filter by.

**Usage**

```bash
cynapse entry append <channel> --type <type> [options]
```

| Option | Effect |
| --- | --- |
| `--type <type>` | Required. A namespaced entry type, such as `sdd.decision`. |
| `--body <text>` | The Markdown body. |
| `--body-file <path>` | Read the body from a file, or from stdin with `-`. Takes precedence over `--body`. |
| `--data <json>` | A typed payload as a JSON object. An array, scalar or invalid JSON exits `2`. |
| `--tag <tag>` | A namespaced tag. Repeatable. |
| `--ref <ref>` | A [reference shorthand](/cynapse/api/refs/) such as `gh:org/repo#12`. Repeatable. |
| `--parent <entry>` | The entry this one replies to. |
| `--awaits <participant>` | Wait for an answer from this participant. Repeatable. |
| `--mention <participant>` | Name a participant, who then follows the thread. Repeatable. |
| `--key <key>` | A key for this write, so sending it again writes nothing. |

**Examples**

```bash
cynapse --as sdd-conductor entry append notes-2 \
  --type demo.note --body "Cutting the release branch." \
  --tag demo.status --ref gh:spikyuni/cynapse#12
# appended 729s7trf/145 to notes-2
```

```bash
# A reply, with a typed payload
cynapse --as council entry append notes-2 --type demo.reply \
  --body "ack" --parent 729s7trf/145 --data '{"ok":true}'
```

```bash
# The body from stdin
git log --oneline -5 | cynapse --as sdd-conductor entry append notes-2 --type demo.log --body-file -
```

```bash
# A safe retry: choose the key up front, so running this twice appends once
cynapse --as sdd-conductor entry append notes-2 --type demo.note --body "once" --key release-note-1
```

## `cynapse entry send`

Append one entry to a participant's address channel, finding it by name. The name resolves as
[`participant resolve`](/cynapse/cli/participant/#cynapse-participant-resolve) does: exactly one active
participant whose id, name, or address handle or alias matches. It takes the same options as
[`entry append`](#cynapse-entry-append).

Sending never creates the addressee. A name that matches no active participant fails with
`unknown_address` (exit `5`), so a typo can't mint a participant; one that matches several fails with
`ambiguous_address` (exit `4`) and lists the candidates. An unregistered participant has no address
channel and can't be sent to. Traffic about a work item belongs on that item's work channel, with
`entry append`; `send` is for direct traffic.

A participant owns its address channel and is a member of it with role `owner`, so what is sent shows in
its [`unread`](/cynapse/cli/read/#cynapse-unread). To read it, run `entry list <handle> --unread` as the owner.

```bash
cynapse --as sdd-conductor entry send reviewer --type demo.question --body "Is the spec ready?"
# sent 5z7ttkek/158 to reviewer
```

## `cynapse entry list`

List a channel's entries in the order they were recorded. Filters combine with AND; the values of one
repeatable filter combine with OR. Each text line is
`id  channel  created  author  type  [tags]  ↳parent  first line of body`. When the body is empty the
line shows the `data` payload instead, and long summaries are truncated at 100 characters.

**Usage**

```bash
cynapse entry list <channel> [options]
```

| Option | Effect |
| --- | --- |
| `--unread` | Only entries after your read cursor that you did not write. Needs `--as`. See [`read`](/cynapse/cli/read/). |
| `--meta-only` | Headers only: no body and no `data`. |
| `--from-summary` | Start at the latest `cynapse.summary` entry, when the channel has one; otherwise list everything. |
| `--type <type>` | Only this type, or every type under a prefix with `prefix.*`. Repeatable. |
| `--exclude-type <type>` | Exclude this type or `prefix.*`. Repeatable. |
| `--tag <tag>` | Only entries with this tag. Repeatable. |
| `--exclude-tag <tag>` | Exclude entries that carry this tag now. Repeatable. |
| `--author <participant>` | Only entries by this author. Repeatable. |
| `--exclude-author <participant>` | Exclude entries by this author. Repeatable. |
| `--view <name>` | Apply a saved [view](/cynapse/concepts/views/). Fails if the channel has no view of that name. |
| `--root <entry>` | Only this thread: the first entry and every reply under it. |
| `--after <entry>` | Only entries recorded after this one. |
| `--limit <n>` | At most this many entries. |
| `--include-deleted` | Include retracted and erased entries. Their line reads `(retracted by <participant>)` or `(erased by <participant>)`. |

`--limit` takes a whole number; anything else exits `2`. A view's filter is combined with
the options you pass, so `--view distilled --author alice` narrows the view further.

An empty result prints `0 entries found` (`0 unread entries found` with `--unread`).

**Examples**

```bash
# Everything in the channel
cynapse entry list notes-2
```

```bash
# What is new for me
cynapse --as council entry list notes-2 --unread
```

```bash
# What nobody has handled yet, leaving out my own entries
cynapse --as council entry list notes-2 --exclude-tag cynapse.handled --exclude-author council
```

```bash
# Poll for anything past the last entry I saw
cynapse --json entry list notes-2 --after 729s7trf/145
```

```bash
# A saved view, headers only
cynapse --as council entry list notes-2 --view only-replies --meta-only
# 729s7trf/155  notes-2  2026-12-24T11:18:39.032437Z  council  demo.reply  ↳729s7trf/145
```

## `cynapse entry show`

Show one entry in full. Under text output the refs are rendered as Markdown links; under `--json` the
entry gets an extra `links` array of [`RenderedRef`](/cynapse/api/refs/) objects alongside its fields.
An unknown entry fails with exit `1`. A retracted or erased entry still shows, without its content, with a
`(retracted by <participant>)` or `(erased by <participant>)` line.

**Usage**

```bash
cynapse entry show <entry>
```

**Examples**

```bash
cynapse entry show 729s7trf/145
```

```text
729s7trf/145  demo.note  by sdd-conductor
channel: notes-2
recorded: 2026-12-24T11:18:35.846825Z
tags: demo.reviewed
refs: [spikyuni/cynapse#12](https://github.com/spikyuni/cynapse/issues/12)

Cutting the release branch.
```

## `cynapse entry delete`

Retract one entry: its body, `data`, refs and tags are hidden, the replies it awaits end, and its id,
author, type and thread stay ([Entries](/cynapse/concepts/entries/#retracting-and-erasing)).
[`entry restore`](#cynapse-entry-restore) undoes it. `entry retract` is another name for the command.
A retracted or erased entry can't be replied to, tagged, pinned or edited. Needs `--as`; anyone may
delete, since no caller can be verified.

With `--erase` the content is removed for good, such as a pasted secret. The output also names anything
that still holds content, and copies of the store that may still hold it.

**Usage**

```bash
cynapse --as <participant> entry delete <entry> [--erase]
```

| Option | Effect |
| --- | --- |
| `--erase` | Remove the content for good. It cannot be undone. |

**Examples**

```bash
cynapse --as builder entry delete jba6b2wz/97
# retracted jba6b2wz/97 in notes-12
cynapse --as builder entry delete jba6b2wz/97 --erase
# erased jba6b2wz/97 in notes-12
```

## `cynapse entry restore`

Undo a retraction. An erased entry fails with `deleted`. Needs `--as`.

```bash
cynapse --as builder entry restore jba6b2wz/97
# restored jba6b2wz/97 in notes-12
```

## `cynapse entry edit`

Change the body of an entry. The entry then carries who edited it and when. A retracted or erased entry
fails with `deleted`; if someone else edited it first, the command fails with `edit_conflict`, so read it
and edit again. Needs `--as`.

**Usage**

```bash
cynapse --as <participant> entry edit <entry> (--body <text> | --body-file <path>)
```

```bash
cynapse --as alice entry edit t6cbx990/97 --body "Can a cursor move back?"
# edited t6cbx990/97 in review-12
```

## `cynapse entry wait`

Wait for an answer. It waits until an entry arrives in the thread of `<entry>`, after it, that someone
other than you wrote, then prints that reply as [`entry show`](#cynapse-entry-show) does (the entry itself
under `--json`). The thread is the whole conversation: the first entry and every reply under it, so you can
wait on your own follow-up as well as on the question that started it. Your own entries never count as
a reply, and replies from before `<entry>` are ignored.

It waits on DNA for changes, and any other process can write the reply. With no reply within `--timeout`,
it fails with code `timeout` and exits `3`, so a caller can tell "nobody answered yet" from a failure.
`--timeout 0` checks once.

When "still waiting" must outlive this process, ask with `entry append --awaits`, or open a
[state record](/cynapse/cli/state/); `entry wait` changes neither.

**Usage**

```bash
cynapse entry wait <entry> --timeout <seconds>
```

| Option | Effect |
| --- | --- |
| `--timeout <seconds>` | Required. Give up after this many seconds; fractions work. Not a number exits `2`. |

Needs `--as`.

**Examples**

```bash
q=$(cynapse --as alice --json entry send bob --type note --body "Which token format?" | jq -r .id)
cynapse --as alice entry wait "$q" --timeout 300
```

```bash
# Branch on the exit code
cynapse --as alice entry wait "$q" --timeout 60
case $? in
  0) ;;                          # the reply was printed
  3) echo "no answer yet" ;;
  *) echo "wait failed" >&2 ;;
esac
```

See also [`tag`](/cynapse/cli/tag/), [`channel pin`](/cynapse/cli/channel/#cynapse-channel-pin) and the
[`Entry`](/cynapse/api/types/#entry) type.
