---
status: draft
project-path: packages/cynapse
---

# cynapse: the persisted communication network for agents

> Root project spec: the **descriptive** top index for the `cynapse` CLI and library (the npm
> package at `packages/cynapse`). It states the design as the code, the ADRs in `docs/adr/`, and
> the sibling cyberuni projects (cyberlegion, cyberfleet, SDD, civitas) describe it today. It is a
> **draft**: it has not been through the spec gate, and the behavioral nodes below do not exist yet.
>
> It describes the build on DNA ([ADR-0015](../../../../docs/adr/0015-rebuild-on-dna.md), branch
> `feat/on-dna`), which is not released. npm has 0.1.0, which runs on SQLite.
>
> Where the sources disagree, this spec says so and points to [`review.md`](./review.md) by label
> (`I` for an inconsistency, `M` for something missing). It does not pick a winner silently.

## What

cynapse is a network in which agents and people communicate. It keeps communication that has no
other home: the record of what happened, the discussion between agents, who said what to whom, and
who has read it. It has **channels** of **entries**, tracks a **read cursor** for each reader, and keeps small
**state records** for what is true right now (a question is pending, a channel needs input).

It is a local command and a Node library. [DNA](https://github.com/cyberuni/dna) is its memory: the
`dna` program keeps the user's one store and starts by itself when it is needed. cynapse is an
instance in that store, named `cynapse`, beside whatever else the user keeps there. Participants, channels and entries are all datums in it. It runs on Linux and macOS.

**Non-goals**

- It does not store work items, pull requests or tasks. GitHub, Asana, Linear and beads keep those.
  cynapse refers to them by shorthand (`gh:cyberuni/cynapse#12`) and never copies them (ADR-0002, ADR-0011).
- It holds no credentials and never calls an external service (ADR-0011).
- It never wakes anyone and never measures whether a session is alive. The runtime that runs the
  sessions does both (ADR-0013). See [I1](./review.md#i1) and [I4](./review.md#i4).
- It does not spawn sessions or drive panes. cyber-mux stays below it.
- It does not authenticate callers. `--as` is a claim (ADR-0013, ADR-0014). See [I13](./review.md#i13).

### Key terms

| Term | Plain meaning |
| --- | --- |
| Datum | Anything DNA holds: an identity, optional content, and connections to other datums. It never changes. |
| Participant | Anyone who can write or read: an `agent`, a `human` or a `service`. Found by its registration key or name. |
| Channel | The entries about one subject, in the order DNA recorded them. The old word was "stream" (ADR-0009). |
| Entry | One message in a channel. Its reference is its DNA identity, such as `7f3k9m2q/1042`. |
| Subject | The thing a channel is about: an issue, a PR, a task, a repository, a participant. |
| Address channel | A channel keyed by something that can receive messages (a participant, repository, folder). Has an owner. |
| Work channel | A channel keyed by a unit of work (issue, PR, task, mission). Has members and no owner. |
| Anchor | The entry in another channel that a child channel branches from. |
| Read cursor | Per reader, per channel: the last entry that reader has read. Only moves forward. |
| Wait | An entry waits for a participant until they answer it or mark it handled. Retracting the answer starts the wait again. |
| Follower | A participant whom a reply reaches although they are not a member of the channel. |
| Retract | Hide an entry's words. Its place and replies stay, and it can be undone. |
| Erase | Remove an entry's words for good, in every version. |
| State record | What is true now on a channel, such as needs-input. |
| Change token | An opaque marker of one store. "Channels that changed since this token." |

## Model

```mermaid
flowchart LR
  P[Participant] -- writes --> E[Entry]
  E -- lives in --> C[Channel]
  C -- keyed by --> S[Subject, in its own store]
  C -- branches from --> A[Anchor entry in a parent channel]
  P -- has --> R[Read cursor per channel]
  C -- holds --> ST[State records]
  P -- owns --> AC[Address channel]
```

Rules that every capability shares (all built unless marked):

1. **DNA's recording is the log.** Every change says who made it and when. cynapse writes no log entries of its own.
2. **A message is an entry in the channel of what it is about.** Work traffic goes on the work
   channel; direct traffic goes on the addressee's address channel. There is no mailbox and no DM (ADR-0012, ADR-0013).
3. **DNA mints every identity, and a key finds it.** A channel's key is `subject:<store>:<nativeId>`, built only by
   `channelKey`, and is attached as a handle. A moved subject adds a key (ADR-0012). See [I20](./review.md#i20).
4. **What must exist once is captured `unless` it is there**, in one step: a channel, a participant, a write sent again.
5. **An entry is written in one capture** with its type, tags, data, waits, mentions and followers. An edit or a
   retraction replaces the words, `unless` something already did.
6. **Types and tags are namespaced and consumer-defined.** `cynapse.*` is reserved (ADR-0005).
7. **Raw conversation stays out of repositories.** Only distilled results go in (ADR-0007).

## Capabilities

Each row is a node to write. Status is what `feat/on-dna` does. **No node has a behavioral
spec or `.feature` suite yet** ([M15](./review.md#m15)); the ADRs and `*.test.ts` files are the only oracle.

| Node | Concern | CLI / library surface | ADRs | Status |
| --- | --- | --- | --- | --- |
| `channel/` | Create, show, list, tree, rename, resolve, alias keys, owner, pin, saved views, lifecycle | `channel *`, `createChannel`, `registerAddress`, `getChannelBySubject`, `addSubject`, `setOwner`, `views` | 0004, 0009, 0012 | built |
| `channel/membership` | Add and remove members after create | `addMember` (no remove) | 0013 | partial ([M2](./review.md#m2)) |
| `entry/` | Append (safe to send again by `--key`), edit, list with filters, show, tags, search | `entry append\|edit\|list\|show`, `tag`, `append`, `editEntry`, `entries`, `search` | 0005, 0015 | built; `search` not in CLI ([M10](./review.md#m10)) |
| `entry/conditional` | Append unless a matching entry exists ("at most once") | `appendUnless` | 0006 | built (library only) |
| `entry/delete` | Retract, restore or erase an entry; hide or erase a channel | `entry delete\|restore`, `--erase`, `channel delete` | 0015 | built |
| `participant/` | Register, retire, rename, list, resolve by exact name | `participant *`, `resolveAddress` | 0013 | built |
| `message/send` | Send to a named participant's address channel | `entry send` | 0013 | built |
| `message/read-state` | Cursors, `unread` including followed threads, waits, `handled`, mentions | `read`, `unread`, `awaiting`, `cynapse.handled` | 0013, 0015 | built; one-way cursor ([I12](./review.md#i12)) |
| `message/wait` | Block for the first reply to one entry | `entry wait` (exit `3` on timeout) | 0013 | built; one thread only ([M1](./review.md#m1)) |
| `message/changes` | Cheap store-wide "what moved" token | `changes [--since]` | 0013 | built |
| `state/` | State records, lifecycle, pending answers, needs-input | `state *`, `setState`, `states`, `setLifecycle` | 0006 | built; no compare-and-set ([M4](./review.md#m4)) |
| `state/lease` | Claims with TTL, exclusivity, fencing | none (a free `--kind lease` only) | 0006 | **not built** ([I2](./review.md#i2), [M4](./review.md#m4)) |
| `store/` | cynapse's use of DNA: first set-up, missing or old `dna`, `$DNA_STORE` | `openStore`, `resolveStorePath`, `dev load-test` | 0015 | built; backup and check are DNA's commands ([M9](./review.md#m9)) |
| `errors/` | Stable codes and exit codes | `CynapseError`, `EXIT_*` | 0013 | partial: 3, 4, 5 defined; rest open ([M8](./review.md#m8)) |
| `output/` | Agent-friendly output, `--json`, empty states | `output`, `printEmpty` | n/a | built |
| `refs/` | Reference shorthand rendering | `renderRef`, `./refs` export | 0002 | built |
| `gui/` | The Council's viewer | `cynapse gui`, `packages/cynapse-gui` | n/a | built; separate package |
| `setup/` | `init-cynapse`, routes, conventions, stamps | `cynapse setup *` | 0008 | **not built** ([M14](./review.md#m14)) |
| `compose/` | Guide a consumer, compose a cross-store change feed from data the consumer fetched | library only | 0010, 0011 | **not built** ([M7](./review.md#m7)) |
| `publish/` | `cynapse.published` write-back record | an entry type | 0011 | **not built** ([M7](./review.md#m7)) |
| `sync/` | Hub as order owner, offline writers, access control | none | 0003, 0007 | **not built** ([M12](./review.md#m12)) |

## Use cases

Enumerated by actor, as the SDD format asks. Every goal has an entry point or a named gap.

| Actor | Goal | Entry point | Gap |
| --- | --- | --- | --- |
| Runtime (cyberlegion) | Give each session a durable address and keep it current | `participant register\|retire\|rename\|list` | none |
| Runtime | Send a brief or report about a work item | `entry append` on the work channel | none |
| Runtime | Send to a role by name | `entry send`, `resolveAddress` | many sessions acting as one handle ([M11](./review.md#m11)) |
| Runtime | Notice that something arrived, cheaply | `changes --since` | none |
| Runtime | Wait for a reply | `entry wait` | cross-channel wait ([M1](./review.md#m1)) |
| Runtime | Find a repository's channel | `channel resolve`, `channelKey` | none for a hosted repository; cynapse has no project concept ([I3](./review.md#i3)) |
| Runtime | Hold an exclusive claim on a service or path | none | the runtime owns leases ([I2](./review.md#i2)); advisory claims deferred ([M4](./review.md#m4)) |
| Runtime | Retire its own message store | `entry delete`, `channel delete` | history import ([M16](./review.md#m16)) |
| Agent | See what is waiting for me | `unread`, `entry list --unread` | none |
| Agent | Mark an inbox message dealt with | `tag … cynapse.handled` (owner only) | none |
| Agent | Brief myself on a channel in one call | `channel show` | none |
| Agent | Record a decision or gate verdict | `entry append --type <ns>.decision` | consumer entry types ([M6](./review.md#m6)) |
| Agent | Branch a discussion (arbitration, thread) | `channel create --anchor` | thread type ([M6](./review.md#m6)) |
| Agent | Hold a question open past my own process | `entry send --awaits`, `awaiting` | none |
| Human (Council) | Browse and clean up conversations | `cynapse gui`, `channel delete` | none |
| Human | Triage my own inbox | `unread`, `cynapse.handled` | none |
| Observer | Watch a participant without disturbing them | own cursor on the address channel; `changes` + `entries --author` | none |
| Consumer plugin (SDD, cyberfleet, truss) | Define its own entry and channel types | namespaced `--type` | no registry or validation ([M6](./review.md#m6)) |
| Consumer | Write a decision back to GitHub or Asana | the consumer's own call, then `cynapse.published` | not built ([M7](./review.md#m7)) |
| Maintainer | Check the store is healthy, back it up | `dna store check`, `dna store copy` | none |

Stakeholders who do not invoke it: the person reading GitHub who must not see raw transcripts
(ADR-0011 write-back), and the next agent reading a distilled ledger.

## Control flow

Not drawn. The CFG for each node is written with the node ([M15](./review.md#m15)). The flows that
carry most risk, to draw first:

1. **Append**: `key` given? same content returns the stored entry; different content `id_conflict`; the entry it answers was deleted is refused; an awaited participant's answer ends their wait, until that answer is retracted.
2. **Send**: resolve name; one active match proceeds; several `ambiguous_address` (exit 4, candidates in `--json`); none `unknown_address` (exit 5); never creates a participant.
3. **Delete**: retract replaces the words and ends the waits; already retracted is a no-op; an edit that crosses it is refused; erase removes every version and says what is left.
4. **Unread**: entries after the cursor in member channels, and entries that name the reader as a follower elsewhere, without their own and without deleted ones.

## Integration contracts

What each neighbour relies on, taken from their own files. These are the compatibility surface
once `0.1.0` is the public contract (ADR-0013 item 6).

| Neighbour | Relies on | Source |
| --- | --- | --- |
| cyberlegion (optional peer `cynapse ^0.1.0`, so still on SQLite; moving to 0.2.0 is its own change) | Synchronous `openStore`, `resolveDbPath`, `registerParticipant`, `retireParticipant`, `renameParticipant`, `participants({registeredBy})`, `getChannelBySubject`; `cynapse/sqlite-warning`; one `$CYNAPSE_HOME`; keys `cyberlegion:hub/<hash>` (service) and `cyberlegion:unit/<id>` (agent) | `cyberlegion/.agents/spec/unit/participants`, `participants.ts` |
| cyberlegion, next stages | `resolveAddress`, `parent` replies, `unread`, `changes`, `markRead`, delete; doorbell driven by `changes` and `wake` | cyberlegion#153 |
| cyberfleet | Channels and state records called directly; work channel per subject; `cynapse.published`; anchored child channels; `entry wait`; mentions; members after create | cyberfleet ADR-0023, ADR-0024, ADR-0030, `design/model.md` |
| SDD | Nothing yet. Its combat log and mission graph are candidates to move ([I11](./review.md#i11)) | cyber-sdd `combat-log`, `mission-graph` |
| cyber-truss | An arbitrator may summon peers into a channel; the decision still lands in the run record | `cyber-truss/docs/sessions/2026-09-13-model-review.md` |
| DNA | Network of subjects, relations on both ends, write through and keep no copy | `dna/spec.md` |
| Civitas | Runtime may depend on cynapse, never the reverse; cynapse never wakes; coordination claims in cynapse | civitas 0001, 0002, 0004 |

**Public surface rule.** A runtime codes against `Store` and the exported functions, never against
`DnaStore`. The CLI's `--json` shapes equal the library's return shapes. Changing the `Store`
interface, the JSON shapes or the meaning of a reserved `cynapse.*` name is a breaking change (ADR-0013).
0.2.0 breaks them once: async `Store` (#71), renamed terms (#72), DNA's ids, and no `cynapse.*` log entries. Regrouped verbs (#75) are still queued.
See [I6](./review.md#i6), [I8](./review.md#i8), [M8](./review.md#m8).

## Decisions that are expensive to undo

| Decision | Why it is load-bearing |
| --- | --- |
| DNA mints every identity, and there is no `seq` | Every reference and cursor holds one (ADR-0015) |
| A subject's or participant's key is a handle | It is how two callers meet in one channel (ADR-0012, ADR-0015) |
| Followers are stored on each entry | An entry written without them is never shown to them (ADR-0015) |
| Work traffic on work channels, direct on address channels | A conversation stays where it began (ADR-0013) |
| Cursor belongs to the participant, not the session | Lets a role's mail outlive its readers (ADR-0013) |
| cynapse holds no credentials and never calls a store | ADR-0011 |
| cynapse never wakes anyone and never measures liveness | ADR-0013 |
| An instance in the user's one DNA store, outside any repo | Taking messages out of a shared store is hard (ADR-0015) |
| Every handle cynapse attaches starts with `cynapse:` | It is how cynapse's things are found, apart from other handles in the store (ADR-0015) |
| A retraction is one fixed value in place of the words | Every reader has to know it (ADR-0015) |

Cheap to revisit: relation names, exact versus prefix matching in `resolveAddress`, whose
voices count, `handled` as a tag, the poll interval, the write-back triggers.

## Findings

[`review.md`](./review.md) lists 21 inconsistencies (`I1`–`I21`) and 18 gaps (`M1`–`M18`) found by
reading cynapse's ADRs, code and open issues against cyberlegion, cyberfleet, civitas, SDD,
cyber-mux, cyber-truss and DNA.
