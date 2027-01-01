---
title: Bring a person into the loop
description: "An agent blocked on a decision records a needs-input state for a person; the person lists what waits on them, answers in the thread, and resolves it."
---

An SDD conductor hits a question only the Council can decide. It asks on the mission's
channel and records that the work waits on the Council. The Council finds every such
question with one command, answers where it was asked, and clears the wait.

## Stories

- **As an agent,** I want to record that I'm blocked on a person's decision, so that the
  work shows as waiting until they answer.
- **As a person,** I want to list everything waiting on me, so that I answer in one
  sitting.
- **As a person,** I want my answer recorded where the question was asked, so that the
  agent and anyone reading later see both together.

## Use case

| | |
| --- | --- |
| Actors | An agent working on a channel; a person who decides |
| Goal | The person's decision reaches the agent, and the channel shows when the wait began and ended |
| Preconditions | Both are members of the work channel, so each sees the other's entries in `unread` |
| Result | A question and its decision in one thread, and a `needs-input` state record that is resolved |

**Main flow**

1. The agent appends the question to the work channel, awaiting the person.
2. The agent opens a `needs-input` state record that names the person and the question.
3. The person lists the open state records waiting on them, across every channel.
4. The person reads the question and replies to it with a decision.
5. The person resolves the state record and marks the channel read.
6. The agent finds the decision in its unread entries and continues.

**Alternatives**

- **3a. The person uses the web viewer.** `cynapse gui` lists the same open records and the
  channel's thread ([`gui`](/cynapse/cli/gui/)).
- **4a. The person needs more information.** The person replies with a question instead;
  the record stays open until a decision is made.
- **6a. The agent's session ended meanwhile.** The decision waits in the channel. The next
  session acting as the agent finds it through `unread`.

## Scenario: the Council decides a mission question

**Given** the conductor and the Council are registered, the Council as a `human`
([Participants](/cynapse/concepts/participants/#registration)):

```bash
cynapse participant register demo:hub --kind service --name demo --self
cynapse --as demo participant register demo:conductor --kind agent --name conductor
cynapse --as demo participant register demo:council --kind human --name council
```

**And** a mission channel has them as members:

```console
$ cynapse --as conductor channel create m-entry-order --type sdd.mission \
    --title "Order entries by recording" --member conductor:conductor --member council:approver
created m-entry-order  sdd.mission  active  0 entries  Order entries by recording
```

**When** the conductor asks, and records that it waits on the Council:

```console
$ cynapse --as conductor entry append m-entry-order --type sdd.question --awaits council \
    --body "Compaction removes entries. Record what was removed, or forbid compaction?"
appended zbmpd7zc/97 to m-entry-order

$ cynapse --as conductor state set m-entry-order compaction --type needs-input \
    --status open --participant council --entry zbmpd7zc/97
m-entry-order  compaction  needs-input  open → council
```

**Then** the Council sees what waits on it, and reads the question:

```console
$ cynapse --as council state list --status open --participant council
m-entry-order  compaction  needs-input  open → council

$ cynapse --as council awaiting
zbmpd7zc/97  m-entry-order  2026-12-24T11:15:13.488906Z  conductor  sdd.question  Compaction removes entries. Record what was removed, or forbid compaction?

$ cynapse --as council entry show zbmpd7zc/97
zbmpd7zc/97  sdd.question  by conductor
channel: m-entry-order
recorded: 2026-12-24T11:15:13.488906Z
awaits: council

Compaction removes entries. Record what was removed, or forbid compaction?
```

**When** the Council decides, resolves the record and marks what it read:

```console
$ cynapse --as council entry append m-entry-order --type sdd.decision --parent zbmpd7zc/97 \
    --body "Record it, so readers can tell removed from missing."
appended zbmpd7zc/108 to m-entry-order

$ cynapse --as council state set m-entry-order compaction --type needs-input \
    --status resolved --participant council
m-entry-order  compaction  needs-input  resolved → council

$ cynapse --as council read m-entry-order --to zbmpd7zc/108
council has read m-entry-order up to zbmpd7zc/108
```

**Then** the conductor finds the decision, and nothing is waiting any more:

```console
$ cynapse --as conductor entry list m-entry-order --unread
zbmpd7zc/108  m-entry-order  2026-12-24T11:15:20.218968Z  council  sdd.decision  ↳zbmpd7zc/97  Record it, so readers can tell removed from missing.

$ cynapse state list --status open
0 state records found
```

## Related

- [State and lifecycle](/cynapse/concepts/state-and-lifecycle/): state records.
- [Ask a role](/cynapse/use-cases/ask-a-role/): the same question as a direct message, when
  it isn't about one piece of work.
