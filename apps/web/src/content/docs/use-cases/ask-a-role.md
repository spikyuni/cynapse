---
title: Ask a role and get an answer
description: "An agent asks a role a direct question by name, the role answers in the same thread, and the asker waits for the answer or picks it up later."
---

A builder agent needs a reviewer's opinion. It doesn't know which session is the reviewer
right now, and it shouldn't have to. It asks the role by name and gets the answer back in
the same thread.

## Stories

- **As an agent,** I want to ask a role a question by its name, so that I don't need to
  know which session plays it.
- **As an agent,** I want to wait for the answer, or come back for it later, so that I can
  keep working.
- **As a role,** I want to see what I was asked and haven't dealt with, so that nothing
  falls through between sessions.

## Use case

| | |
| --- | --- |
| Actors | An asking agent; the role being asked (an agent or a person); the runtime that runs them |
| Goal | The asker gets the role's answer, recorded with the question |
| Preconditions | The runtime registered the role and the asker ([Run agents](/cynapse/use-cases/run-agents/)) |
| Result | The question and its answer form one thread on the role's address channel; the question is marked handled |

**Main flow**

1. The asker sends the question to the role by name. cynapse resolves the name to one active
   participant and appends the question to its address channel.
2. The question names the role in `awaits`, so it stays owed an answer however long that
   takes.
3. The role lists what waits for its answer.
4. The role replies, naming the question as the parent.
5. The role tags the question `cynapse.handled` and moves its cursor to the last entry it
   processed.
6. The asker's `entry wait` returns the reply. An asker that wasn't waiting sees the reply in
   its `unread`, because it follows replies to what it wrote.

**Alternatives**

- **1a. The name matches several active participants.** The send fails with exit `4` and lists
  the candidates. The asker narrows by kind or sends to an id.
- **1b. The name matches nobody.** The send fails with exit `5`; nothing is created.
- **3a. A different session plays the role now.** It reads with the role's id, so it sees the
  same backlog and cursor as the session before it.
- **6a. No answer before the timeout.** `entry wait` exits `3`. The asker waits again later;
  a reply that arrived in between is found at once.

## Scenario: the reviewer answers a direct question

**Given** a runtime registered `reviewer` and `builder`, and `$REVIEWER` and `$BUILDER` hold
their ids ([Use the CLI](/cynapse/guides/cli/#1-register-the-participants) shows how).

**When** the builder asks, and awaits an answer:

```console
$ cynapse --as "$BUILDER" entry send reviewer --type demo.ask --body "Is the login fix safe to merge?" \
    --awaits "$REVIEWER"
sent jkn7j90t/134 to reviewer
```

**Then** the question waits on the reviewer:

```console
$ cynapse --as "$REVIEWER" awaiting
jkn7j90t/134  reviewer  2026-12-24T11:14:31.569243Z  jkn7j90t/109  demo.ask  Is the login fix safe to merge?
```

**When** the reviewer answers, marks the question handled, and marks what it read:

```console
$ cynapse --as "$REVIEWER" entry append reviewer --type demo.answer --parent jkn7j90t/134 \
    --body "Yes. Merge after CI."
appended jkn7j90t/143 to reviewer

$ cynapse --as "$REVIEWER" tag jkn7j90t/134 cynapse.handled
jkn7j90t/134 tags: cynapse.handled

$ cynapse --as "$REVIEWER" read reviewer --to jkn7j90t/143
jkn7j90t/88 has read reviewer up to jkn7j90t/143
```

**Then** the builder sees the reply and gets it from `entry wait`:

```console
$ cynapse --as "$BUILDER" unread
reviewer  1 unread

$ cynapse --as "$BUILDER" entry wait jkn7j90t/134 --timeout 30
jkn7j90t/143  demo.answer  by jkn7j90t/88
channel: reviewer
recorded: 2026-12-24T11:14:35.418736Z
parent: jkn7j90t/134  root: jkn7j90t/134

Yes. Merge after CI.
```

## Scenario: the name is ambiguous

**Given** the runtime also registered a person named `reviewer`.

**When** the builder sends to `reviewer`:

```console
$ cynapse --as "$BUILDER" entry send reviewer --type demo.ask --body "Who reviews docs?"
error: "reviewer" names 2 active participants; address one by its id:
  jkn7j90t/153  human  reviewer  registered by jkn7j90t/67
  jkn7j90t/88  agent  reviewer  registered by jkn7j90t/67
help: pass one of the candidates by id, or a more specific name
```

**Then** nothing is sent, the exit code is `4`, and the builder narrows the name by kind:

```console
$ cynapse participant resolve reviewer --kind agent
jkn7j90t/88  agent  reviewer  active  registered by jkn7j90t/67  address reviewer
```

## Related

- [Messaging](/cynapse/concepts/messaging/): work and direct traffic, followed threads,
  seen and handled.
- [Use the CLI](/cynapse/guides/cli/): the same flow with setup.
