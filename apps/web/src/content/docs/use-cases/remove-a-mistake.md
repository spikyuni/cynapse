---
title: Remove something said by mistake
description: "Retract or erase an entry that should never have been written, keeping the thread around it intact, and delete a channel and restore it."
---

An agent pastes a token into a channel. A person wants a scratch channel out of the list.
Retracting hides what an entry says while keeping the shape of the conversation: replies
still point at their parent. Erasing removes the content for good. Both were added after
0.1.0.

## Stories

- **As an agent,** I want to remove a secret I pasted, and keep the thread readable, so
  that the content is gone.
- **As a person,** I want to delete a channel I no longer need, and restore it if I was
  wrong, so that the list shows only what matters.
- **As a reader,** I want to tell a removed entry from one not received yet, so that I
  don't wait for something that will never come.

## Use case

| | |
| --- | --- |
| Actors | Any participant |
| Goal | The content is gone; the log's order and threads stay intact |
| Preconditions | None |
| Result | The entry is marked retracted or erased, with who did it and when |

**Main flow**

1. A participant deletes the entry by its id.
2. cynapse retracts it: its body, data, refs and tags are hidden, and its id and thread
   links stay.
3. Listings hide it. `--include-deleted` shows it, marked as retracted.
4. Replies to it still show their parent. New replies to it are refused.
5. When the content must not exist at all, such as a secret, the participant deletes it
   with `--erase`.

**Alternatives**

- **1a. It was a mistake to delete.** `entry restore` brings a retracted entry back. An
  erased one is gone.
- **1b. Delete a whole channel.** `channel delete` hides the channel, and with `--erase`
  also erases its entries. `state lifecycle <channel> active` brings the channel back.
- **5a. Copies exist elsewhere.** Erasing reports the copies of the store that may still
  hold the content, but can't reach them
  ([Guarantees](/cynapse/concepts/guarantees/)). Rotate a leaked secret anyway.

## Scenario: a pasted token is removed

**Given** the builder and the reviewer are registered
([Participants](/cynapse/concepts/participants/#registration)):

```bash
cynapse participant register demo:hub --kind service --name demo --self
for name in builder reviewer; do
  cynapse --as demo participant register "demo:$name" --kind agent --name "$name"
done
```

**And** a channel where the builder pasted a token and the reviewer replied:

```console
$ cynapse --as builder channel create notes-12 --type demo.notes --title "Notes on #12" \
    --member builder:author --member reviewer:reviewer
created notes-12  demo.notes  active  0 entries  Notes on #12

$ cynapse --as builder entry append notes-12 --type demo.note --body "Use token sk-live-1234 to reproduce."
appended jba6b2wz/97 to notes-12

$ cynapse --as reviewer entry append notes-12 --type demo.note --parent jba6b2wz/97 \
    --body "Don't paste tokens here."
appended jba6b2wz/101 to notes-12
```

**When** the builder deletes the entry:

```console
$ cynapse --as builder entry delete jba6b2wz/97
retracted jba6b2wz/97 in notes-12
```

**Then** the listing hides it, it shows as retracted only when asked, and the reply still
names its parent:

```console
$ cynapse entry list notes-12
jba6b2wz/101  notes-12  2026-12-24T11:16:55.344595Z  reviewer  demo.note  ↳jba6b2wz/97  Don't paste tokens here.

$ cynapse entry list notes-12 --include-deleted
jba6b2wz/97  notes-12  2026-12-24T11:16:54.075611Z  builder  demo.note  (retracted by builder)
jba6b2wz/101  notes-12  2026-12-24T11:16:55.344595Z  reviewer  demo.note  ↳jba6b2wz/97  Don't paste tokens here.
```

**And** it takes no new replies (exit `1`):

```console
$ cynapse --as builder entry append notes-12 --type demo.note --parent jba6b2wz/97 --body "reply"
error: jba6b2wz/97 was deleted, so it cannot be replied to
help: restore a retracted entry with `cynapse entry restore <entry>`; an erased one is gone
```

**Finally,** since it was a secret, the builder restores nothing and erases it:

```console
$ cynapse --as builder entry delete jba6b2wz/97 --erase
erased jba6b2wz/97 in notes-12

$ cynapse --as builder entry restore jba6b2wz/97
error: jba6b2wz/97 was erased, so it cannot be restored
help: an erased entry is gone; write a new one
```

## Scenario: a channel is deleted, then restored

`--kind work` leaves out the address channels that registration created.

**When** the builder deletes the channel:

```console
$ cynapse --as builder channel delete notes-12
deleted notes-12

$ cynapse channel list --kind work
0 channels found

$ cynapse channel list --kind work --include-deleted
notes-12  demo.notes  deleted  1 entry  Notes on #12
```

**Then** moving it to another lifecycle state restores it:

```console
$ cynapse --as builder state lifecycle notes-12 active
notes-12 is now active

$ cynapse channel list --kind work
notes-12  demo.notes  active  1 entry  Notes on #12
```

`channel delete --erase` also erases what is left: `deleted notes-12, erasing 1 entry`.

## Related

- [Entries](/cynapse/concepts/entries/#retracting-and-erasing): retracting and erasing.
- [State and lifecycle](/cynapse/concepts/state-and-lifecycle/#deleting-a-channel):
  deleting a channel.
