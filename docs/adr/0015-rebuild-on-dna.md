# ADR-0015: Rebuild cynapse directly on DNA

## Status

Accepted by the owner, 2026-12-24. Proposed 2026-12-23. Answers
[#115](https://github.com/spikyuni/cynapse/issues/115). Built on the branch `feat/on-dna`, not released.

Brought up to DNA 0.2.0 on 2026-12-30: an instance became a view, a handle became an alias, and voices are
gone, so cynapse asks about its own view instead of asking with every voice.

Points marked *owner* are the owner's own rulings.

## Context

[DNA](https://github.com/cyberuni/dna) is a store in which everything is a datum: an identity,
optional content, and connections to other datums, each in a named role. A datum never changes.
A later fact replaces or withdraws an earlier one, and the earlier one stays readable. DNA records
who captured each datum and when.

DNA tried 25 goals of cynapse on its store. 23 work, bringing in older messages is awkward, and
reaching another machine is missing
([results](https://github.com/cyberuni/dna/blob/main/.research/cynapse-on-dna/goals.md)).

cynapse is at 0.1.0. Its one known consumer is cyberlegion, which uses it for a participant list.
There is little to protect, so the rebuild can change the public contract once, before more
depends on it.

## Decision

**cynapse is the network, and DNA is its memory** (*owner*). cynapse decides who can reach whom,
where a message goes and what asks for attention. DNA keeps what was said, by whom, about what,
and what is still open. DNA replaces the SQLite store and the `Store` interface above it. It is
not a second engine behind today's interface (*owner*).

### The rule of no daemon is withdrawn

ADR-0007 ruled out a daemon. That rule no longer holds (*owner*). DNA has a service that starts on
the first request and stops when it is not used, and cynapse relies on it.

The rule existed to avoid setup, supervision and state lost with a process. DNA's service needs no
setup, nobody has to start it, and what it has confirmed is in the store file. cynapse adds no
process of its own, because nothing here needs one. ADR-0013 stands: cynapse wakes nobody and
measures no session.

### `dna` is a program the user installs

The `dna` program installs with curl and updates with `dna update`. npm carries only its
TypeScript client. When the program is missing, or too old for the client, cynapse fails with a
stable error code and prints the command that fixes it. cynapse never installs it by itself.

**cynapse supports Linux and macOS** (*owner*). DNA 0.2.0 has a build for
each.

### How cynapse's things are written

| cynapse | On DNA |
| --- | --- |
| Participant, channel | A datum. Its name, kind, owner, status and lifecycle are facts about it |
| Channel's subject, participant's registration key, readable handle | DNA aliases attached to it |
| Message (today's entry) | A datum, with its words in the field `dna:text` |
| Its place in a channel | A membership datum: member, set |
| Type, author, channel | Connections of the message itself |
| Tags, refs, data, mentions | Facts captured with the message |
| Reply | The message connects `answers` to the other message, in any channel |
| Child channel | The channel connects the message it branches from |
| Read cursor | The fact `dna:read_to`, by the participant, about the channel |
| Handled | The fact `dna:dealt_with` |
| Pending answer | The fact `dna:awaits`, with the person as its value |
| Follower of a thread | A connection of each message, in the role `follower` |
| State record, lease | A fact. A lease has an `ends_at`, so it runs out without cleanup |

The behavioral nodes in the spec settle the exact fields. Three rules hold for all of them:

1. **A message is written in one capture, with everything it has.** cynapse does not use DNA's
   `post`, because `post` takes no type. The type would be a second capture, and a reader in
   between sees a decision that does not say it is one.
2. **What must exist once is captured `unless` it is there.** This covers registering, opening a
   subject's channel, claiming and writing back. DNA checks and writes in one step.
3. **DNA's recording is the log.** It says who changed what, and when. The `cynapse.*` entries that
   repeat this are no longer written, so they no longer appear in unread counts.

### When a wait ends, and who follows a thread

**A wait ends when the person it waits for answers, or marks it handled.** DNA ends every wait on a
message at any answer. Then an asker who adds a line to their own question takes it out of the
other's inbox, unanswered (tried). So the answer of an awaited participant also captures `dealt
with` about their wait, and cynapse asks only for that.

**Each message names who follows it:** the followers of the message it answers, that message's
author, and everyone it mentions, without its own author. ADR-0013 derived this from every thread
someone wrote in, which on DNA is a request for each of them: over a second for an author of 1,500
messages. Stored on the message, it is one question. A mention is captured only when the writer
names the participant. cynapse reads no names out of a text.

Only the cursor marks something as read. ADR-0013 also counted a reader's own later reply in the
thread, which marks messages read that they may not have seen.

### Identity: DNA mints it, and a key finds it

A channel's id is no longer UUIDv5 of its subject, and a participant's id is no longer UUIDv5 of
its registration key. DNA mints both. The key strings stay as ADR-0012 and ADR-0013 define them,
and each becomes a DNA alias.

DNA does not force an alias to be unique. So every capture that attaches a key names that key in
`unless`, asked in cynapse's view. Two runtimes that open one subject at once then get one channel,
and the second is told which.

The cost is that a caller can no longer work out an id without asking the store. `channelIdOf`
goes away, and `getChannelBySubject` remains.

A message's id is DNA's too. A caller that must be able to send again safely gives a key, which
becomes an alias and is checked by `unless`. This is the protection of today, where a retry is
only recognized when the caller supplied the id.

### Order: the recording, with no `seq`

DNA has one writer and gives the members of a set in the order they were recorded. That is the
arrival order `seq` stands for, so cynapse writes no number. "After this message" replaces "after
this `seq`", and the short reference to a message is its DNA identity, such as `7f3k9m2q/1042`.

ADR-0003 wanted `seq` for two reasons. A UUIDv7 cannot be shortened, and DNA's identities are
already short. A gap in the numbers shows a missing message, which matters only between machines,
where the design is open anyway.

Reading a channel, the newest messages, what is unread, the replies in a thread, and what waits for
someone were each tried without numbers, and work.

### Whose words count: everyone's

**cynapse records in its view and asks about its view.** What is recorded in a view is in it, whoever
recorded it. So every participant's messages and retractions count, and nobody has to be added to
anything first. This matches the rule that who may delete is the application's concern, not
cynapse's (*owner*). A correction counts in every view, whoever makes it.

The setting is in one place in cynapse's library. A participant is a claim, as ADR-0013 says: DNA
trusts the author it is given.

### Taking back: retract by default, erase when asked

There are two actions, and retract is the default (*owner*).

**Retract** hides the words and can be undone. cynapse replaces the message's text with one fixed
value, `cynapse:removed` (*owner*).

- It hides the text whatever was edited before. Withdrawing the text instead brings back the
  version before the last edit, which may be the secret that the edit took out.
- The message stays, so its place, its replies and channels that branch from it stay.
- "Removed" can be told from "never had words".
- Withdrawing the replacement undoes it, and the text is what it was before.

Retracting an answer brings the wait back that the answer ended.

A retraction also withdraws the message's `awaits`, in the same capture, or the message would go
on waiting in someone's inbox. Undoing it brings both back.

**A retraction and an edit are captured `unless` something already replaced the version they
replace.** Without this, an edit that crosses a retraction puts words back: DNA keeps two
replacements of one fact, and reports both.

**Erase** removes content for good, such as a pasted secret. It uses DNA's `erase` with the field
`dna:text`, and with the field that holds the message's data. Every version goes, also retracted and
replaced ones. The identity, what the message connects to, and a record of the erasure stay.

- DNA lets anybody erase. cynapse erases in its own name, `cynapse:self`, with the participant who asked
  as the reason. DNA keeps the record in a view of its own, and it names them.
- The answer lists what is left and which copies of the store may still hold the content. cynapse
  passes both on. The same words quoted in another message are not found.

Deleting a channel follows the same split. By default it only moves the channel to the lifecycle
state `deleted`, which hides it and can be undone. Today it also erases every entry. On DNA that is
the separate, explicit action, which erases each message.

### Existing data: start again

cynapse starts without the old messages, and leaves `$CYNAPSE_HOME/cynapse.db` where it is (*owner*). It neither imports
nor deletes that file.

An import would date every message to the day of the import, with the real time attached beside
it, and every view would have to choose between the two. The one store looked at holds mostly
participant registrations, and cyberlegion registers its live units again when it next syncs.

### cynapse is a view in the user's one store

cynapse makes no store of its own. It makes a view named `cynapse` in the user's DNA store
(*owner*), which it finds as `dna` does: `$DNA_STORE`, else `~/.local/share/dna/store.dna`. So a
message can be connected to anything else the user keeps there. `$CYNAPSE_HOME` is no longer read, and
a runtime that sets `$DNA_STORE` passes it on to its agents.

A question about the view leaves out what the user keeps elsewhere. The view does not stop a caller
who names something by its id, and DNA looks aliases and names up as text. So cynapse keeps to its own things:

- Each alias it attaches starts with `cynapse:`. Without that, an alias such as `type:note` of someone
  else was taken for cynapse's own (tried).
- What a caller names by its id may be someone else's, so what is not an entry is refused as not found.
- It erases only what it has found to be an entry of its own, because anybody can erase anything in the
  store.
- It acts as a person named `cynapse:self`. With the plain name, it acted as whatever the user already had
  that is called "cynapse", such as a project (tried).
- `dev seed` refuses the user's own store, so no example goes into it and `--reset` cannot delete it.

What it costs: every change in the store wakes whoever waits for a message, who then looks and waits
on. A copy of the store holds the user's notes and the agents' messages together. Messages cannot be
moved or deleted as a file.

### The public contract changes once

The library waits for DNA, so every call is async. The breaking changes that were queued (renamed
terms, stable error codes) land in the same release, 0.2.0 (*owner*). cyberlegion accepts
`^0.1.0`, which leaves 0.2.0 out, so nothing breaks until it moves.

## What was tried

On throwaway stores, on 2026-12-23, with DNA built from source that day.

| Tried | Result |
| --- | --- |
| Retract an edited message by replacing its text | Hidden. Its place and reply stay |
| Undo it with one withdrawal | The edited text is back, not the first one |
| Retract, then edit the version that was retracted | Both stand, and the words show |
| The same two at once, each with `unless` | One is captured, and the other is refused |
| Retract, withdraw `awaits`, undo, retract again | Works, each in one capture |
| 8 callers open one channel at once | One made it. The other 7 were told which |
| 100 decisions by `post` and then a type, with a reader beside | 94 of 567 reads saw one without its type |
| 200 messages at once, each in one capture without a place | Read in the order recorded, all with their type |
| Erase someone else's message as `cynapse`, for a participant | Erased, and the record names the participant |

## What this changes

| Record | Effect |
| --- | --- |
| [0003](0003-entry-identity-and-order.md) | Superseded: DNA's identity, and order from the recording |
| [0004](0004-stream-identity-handles-and-anchors.md) | Amended: no derived ids. Handles and branching stay |
| [0006](0006-state-views-and-lifecycle.md) | Amended: a state is a fact, and its history needs no entry |
| [0007](0007-stock-sqlite-outside-the-repository.md) | Superseded, except that raw conversation and the store stay outside repositories |
| [0012](0012-channels-are-keyed-by-subject.md) | Amended: the key is a DNA alias, not the source of the id |
| [0013](0013-messaging-between-participants.md) | Amended: participant ids, the integration contract, and replies in any channel |
| [0014](0014-deleting-entries-and-channels.md) | Superseded: retract by default, erase when asked |

Open issues that this probably makes unnecessary are #71, #74, #79, #80, #83, #86 and #88. Each needs a look
before it is closed.

## Considered options

- **DNA behind today's `Store` interface.** Rejected (*owner*). It keeps two stores in step, and
  the interface has no place for connections, corrections or questions about the past.
- **Stay on SQLite.** Rejected (*owner*). cynapse would build edits, leases, backup, checks and
  waiting across channels itself, which DNA has.
- **Retract by withdrawing every version of the text.** It hides the words, but cannot be told from
  a message that never had any, and undoing it takes one withdrawal for each version.
- **Ask about the whole store**, with `all`. Rejected: it gives nothing more, because all that cynapse
  records is in its view, and it brings back what the user keeps elsewhere.
- **Keep `seq` as the content of the membership.** The writer would have to choose the number and
  retry when another writer took it. DNA's `post` numbers by itself, but takes no type.
- **Import the old store.** Rejected: see above.

## Consequences

- cynapse needs `dna` 0.2.0 or later, and its client from npm. The client and the program go together, so a
  breaking release of DNA needs a release of cynapse.
- Every CLI call waits for a service, and the first one also starts it.
- What was said, corrected and known at an earlier moment can be asked.
- Finding what waits for a participant slows down as they are asked more: 330 ms after 10,000
  answered questions, by DNA's measurement.
- The tests run against a real `dna` on a temporary store, so CI has to install it.

**Expensive to undo:** one shared store, the `cynapse:` aliases, ids minted by DNA, no `seq`, how a retraction is
written, and followers on each message. They shape every message that is stored or referred to. **Cheap to change:** the settings of a question,
the names of fields, and when a caller has to give a key.

**Not settled here:** several sessions that act as one participant, confidential channels, and
other machines. The first is left to the spec's message nodes. Until then the cursor belongs to
the participant, as in ADR-0013. The last two wait for DNA's design for sharing
between machines.

## The owner's answers

- **Q1.** "We should not create new store. we should create instances within the store" (2026-12-24). DNA calls an instance a view since 0.2.0.
- **Q2.** `seq` and `handle#seq` go, and DNA's identity is the reference (2026-12-24).
- **Q3.** Everyone's messages count, and a reader who wants fewer names the authors. Accepted with this
  record (2026-12-24).
- **Q4 to Q6.** No import of the old store, DNA's service is fine, and a retraction replaces the text
  with `cynapse:removed` (2026-12-23).

## Related

- Issue [#115](https://github.com/spikyuni/cynapse/issues/115).
- DNA's [specification](https://github.com/cyberuni/dna/blob/main/spec.md) and
  [decisions](https://github.com/cyberuni/dna/blob/main/packages/dna/docs/decisions.md) (D83, D85 to
  D87, D101 to D104, D108).
