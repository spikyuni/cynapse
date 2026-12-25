# What cyberlegion and cyberfleet need from a message bus

This lists what the two consumers do with messaging today, and whether cynapse on DNA covers it. Every need comes from their code, not from design documents. Both repositories are public.

Read on 2026-12-24: cyberlegion at `eb092d5`, cyberfleet at `84d24b6`, and the cynapse working tree on `feat/on-dna`, which was uncommitted and being edited during the read. cynapse line numbers may have moved. Nothing was run against cynapse or DNA, so every verdict comes from reading code.

Paths:

- `L:` is `cyberlegion/packages/cyberlegion/src/`
- `F:` is `cyberfleet/packages/cyberfleet/src/`
- `C:` is `packages/cynapse/src/`
- `DS` is `C:store/dna-store.ts`

"Has" means the store can do it, even if the runtime makes the call. "Lacks" includes things that ADR-0013 leaves to the runtime; those say "by design".

cyberfleet has no mail code of its own. It uses cyberlegion's mail through the library (`F:sessions/ask.ts:5`, `F:sessions/plan.ts:118`, `F:jump.ts:193`) and tells agents to run the `cyberlegion mail` commands.

## Addressing and identity

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N1 | Send to an id or a name; an unknown one fails before anything is written | `L:message.ts:56`, `L:identity.ts:872-879` | has | `resolveAddress` (`DS:289`), then `append`. |
| N2 | An ambiguous name fails and lists the ids | `L:identity.ts:691-698` | has | `ambiguous_address` with candidates, exit 4 (`DS:289-330`). |
| N3 | A name resolves to live units only, but an explicit id still reaches an exited one | `L:identity.ts:700-712`, `872-874` | partial | `resolveAddress` drops retired participants even by id. The caller has to find the address channel by subject or handle and append to it. |
| N4 | A standing owner wins over a unit with the same name; `--owner` never lands in a session's inbox | `L:identity.ts:692-693`, `727-732` | partial | `kinds: ['human']` reaches the owner. A plain resolve reports ambiguity instead of preferring the owner. |
| N5 | A durable inbox with no session behind it: owner and project service | `L:identity.ts:579-589`, `L:service.ts:89-108` | has | Register a `human` or `service` participant. |
| N6 | Reach a project by its repository | `F:project-address.ts:14-24`, `L:participants.ts:99-136` | has | A channel keyed by subject, `getChannelBySubject`. |
| N7 | Pick a unit by repository, branch or task number | `L:identity.ts:885-935`, `F:jump.ts:175` | lacks | By design: this reads runtime records, not the bus. |
| N8 | Separate, isolated hubs (`--space`) | `L:paths.ts:51-58` | has | `--db` or `CYNAPSE_HOME`. |

## Registration and retiring

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N9 | Registering again refreshes, never duplicates | `L:identity.ts:501-560` | has | `registerParticipant` by key (`DS:188`). |
| N10 | Rename a unit | `L:participants.ts:71-74` | has | `renameParticipant`; the old handle stays. |
| N11 | Retire, revive, and reconcile everything one hub registered | `L:participants.ts:44-83` | has | `retireParticipant`, `participants({registeredBy})`. The status is now `active`, not `live`. |
| N12 | Closing or pruning a unit deletes its whole mailbox | `L:decommission.ts:144`, `L:identity.ts:1280-1289`, `L:message.ts:167` | partial | Retiring keeps everything. `deleteChannel(ref, author, {erase: true})` erases the words, but the participant and the record stay. Decide whether that is enough. |
| N13 | One owner per project service, fenced by a lease generation | `L:service.ts:164-183`, `F:captain.ts:13-19` | lacks | `setState` has no conditional write (`DS:1175`). By design for now: keep the lease and its lock in cyberlegion. |
| N14 | Point an owner at the unit standing in for it (`unit claim`) | `L:identity.ts:778-815` | lacks | By design: presence belongs to the runtime (`C:store/types.ts:17-21`). |

## Sending

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N15 | A send is atomic and durable on its own, with no daemon waiting on the reader | `L:message.ts:55-77`, `L:store/file-store.ts:49-54` | has | One DNA capture per entry (`DS:694`). N44 covers the program it needs. |
| N16 | Body from a flag, a file or stdin | `L:message.ts:81-87` | has | `--body`, `--body-file -`. |
| N17 | Keep where the sender was (pane, repository, branch) after its record is pruned | `L:store/store.ts:26-36`, `L:message.ts:27-41` | has | Put it in `data`. The runtime has to fill it in. |
| N18 | Find any message by its id, hub-wide | `F:jump.ts:95`, `193-202` | has | `entry(id)`. The id format changes, see Migration. |

## Delivery and wake

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N19 | Ring the recipient's pane after a send; `--no-nudge`; never ring the sender | `L:console/doorbell.ts:145-246` | lacks | By design: cynapse never wakes anyone (`C:store/types.ts:76-81`). The runtime rings after `append`. |
| N20 | Spawn a presence in an owner's home, or ring the main pane only when focused | `L:console/doorbell.ts:168-226` | lacks | By design, as N19. |
| N21 | Stream new mail as it arrives (`mail watch`) | `L:wake/watch.ts:22-44` | partial | `changes(token)` returns changed channels, at once. There is no blocking call across channels, and no call that returns the new entries. |

## Inbox, unread and ack

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N22 | List an inbox, all or unhandled, by sender | `L:message.ts:103-112`, `L:cli.ts:1103` | has | `entries(channel, {excludeTags: ['cynapse.handled'], authors})`. |
| N23 | Ack one message, in any order | `L:message.ts:143-145`, `L:store/file-store.ts:110-120` | partial | The `cynapse.handled` tag does this, for the channel owner on an address channel only (`DS:956`). `unread` and `--unread` use a single forward cursor (`DS:974`) and ignore the tag, so they are not the inbox. |
| N24 | Read and ack in one step, saying whether it was already acked | `L:message.ts:150-158` | partial | Two calls, and `addTags` does not say whether it changed anything. |
| N25 | Read another unit's inbox without acking, telling none, empty and unreadable apart | `L:message.ts:118-134`, `F:sessions/plan.ts:118-126` | has | Reading changes nothing; no channel, an empty list and an error are distinct. |
| N26 | A session reads and acks a standing owner's mail | `L:cli.ts:1142-1151`, `L:identity.ts:739-752` | has | Act as the owner (`--as`). Nothing checks who does so. |
| N27 | Delete a message | `L:message.ts:161`, `L:cli.ts:1153` | has | `retractEntry`, `eraseEntry`. |

Read receipts: neither consumer shows a sender whether a message was read, so there is no row. cynapse exposes member cursors, but handled tags are what would answer it.

## Threads and replies

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N28 | The sender chooses a thread id, puts it in a brief or a message body, and several messages share it | `L:store/store.ts:13`, `F:sessions/ask.ts:54-64` | lacks | A thread is rooted at an entry id, known only after the first write. There is no caller-chosen thread name and no filter on `data`. A work channel per thread (`createChannel` with `key`) is the nearest thing. |
| N29 | A reply points at a message and reaches the original sender | `L:message.ts:20-24`, `L:cli.ts:988` | partial | `--parent` works across channels and the parent's author follows the thread. A reply left in the recipient's channel cannot be acked by the sender (N23), so a convention is needed: reply into the sender's address channel. |

## Awaiting replies and timeouts

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N30 | Block until a reply on a thread, from one named sender, then consume it | `L:wake/await.ts:38-60`, `F:sessions/ask.ts:69-92` | partial | `wait` takes an entry id and returns the first reply by anyone but the waiter (`DS:1074`). No sender filter, no ack. Parallel questions work, one entry each. |
| N31 | Return "still waiting" at a 240 s cap so the agent re-runs, distinct from the 600 s overall timeout; 0 waits for ever | `L:wake/await.ts:23-57`, `L:cli.ts:1163-1210` | partial | One required timeout, exit 3. No "waiting" outcome and no wait without limit. |
| N32 | A sender marks that it is blocked on the reader, and the reader sees it | `L:store/store.ts:19-21`, `L:runtime/inject-inbox.ts:19`, `F:sessions/plan.ts:124` | has | `awaits` and `awaiting`. The wait ends when the awaited participant answers or handles it. |

## Types, priorities and subjects

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N33 | An optional subject, shown in listings | `L:store/store.ts:11`, `L:cli.ts:1040`, `F:sessions/summary.ts:61` | partial | No subject field. It would go in `data`. |

Neither consumer has message types or priorities beyond the blocked mark. cynapse requires a type on every entry, so the runtime has to pick one.

## Retention and pruning

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N34 | Keep mail, read or unread, for as long as the address exists | `L:store/file-store.ts:110-120` | has | Nothing expires. |

Neither consumer prunes mail by age. Deleting a mailbox is N12. `ChannelTraits.retention` is declared in `C:store/types.ts:76` and the store does not act on it.

## Concurrency, locking and reach

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N35 | Many processes send at once with no loss or torn record | `L:store/file-store.ts:30-54` | has | One capture per send, with an optional retry key. |
| N36 | Many units register at once | `L:participants.ts:191-193` | partial | Two participants with the same name registering at once can both pick the same address handle; the loser gets `handle_taken` (`DS:393`, `DS:1581`). Read from code, not tested. |
| N37 | One hub for every repository and worktree of a user | `L:paths.ts:46-58` | has | One store under `~/.cynapse`. |

Neither consumer reaches another machine today.

## Hooks, surfacing and performance

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N38 | At session start, show unread bodies for the session and for every standing owner, without acking | `L:runtime/inject-inbox.ts:44-106` | partial | No single call returns unhandled entries across channels. The hook asks per channel. |
| N39 | Replace 1 s polling in `await` and `watch`, including many parallel awaits | `L:wake/await.ts:4`, `L:wake/watch.ts:3`, `F:sessions/ask.ts:69` | has | `wait` blocks on DNA changes, up to 60 s a turn. Any write in the store wakes every waiter. |
| N40 | Reading an inbox stays cheap as it grows (hook, sweep, waits) | `L:store/file-store.ts:23-28`, `96-103` | partial | `entries` loads every message in the channel and every channel, then filters and limits in memory (`DS:788`). Channel reads load all messages for their counts (`DS:1286`). Latency is unmeasured. |

cyberlegion puts no cap on a mailbox: each read parses every file, and acked mail stays. No live mailbox was opened, so real sizes are unknown.

## Failure behaviour

| id | need | where it comes from | cynapse | what is missing |
| --- | --- | --- | --- | --- |
| N41 | A failed wake never fails a send | `L:cli.ts:1007-1024` | has | Send and wake are separate. |
| N42 | Without the bus installed or usable, commands carry on silently | `L:participants.ts:163-174`, `181-199` | partial | `openStore` reads nothing (`C:store/open.ts:20`), so a missing `dna` shows up at the first call, and the sync prints a "skipped" line after every unit command. |
| N43 | A broken record is reported by name, never read as empty | `L:store/file-store.ts:14-20`, `L:message.ts:127-133` | has | Store errors are thrown as `CynapseError` (`C:store/network.ts:140`). |
| N44 | Messaging works from the package alone, with no other program or service | `L:store/file-store.ts:83-86` | lacks | Needs the `dna` program and its service. `@cyberuni/dna` is a git dependency. ADR-0015 says cynapse cannot be released until `dna` installs on Linux and macOS. |

## Migration: where cynapse is already imported

Only cyberlegion imports cynapse, as an optional peer at `^0.1.0` (dev-pinned to `0.1.0`). It does not use `seq`. cyberfleet imports nothing from it; `F:project-address.ts:3-5` only mentions it.

The working tree's `packages/cynapse/package.json` still says `0.1.0`. ADR-0015 says the DNA store ships as `0.2.0`, which `^0.1.0` excludes. Publishing it as any `0.1.x` would break cyberlegion, mostly without an error.

| use | today | must change to |
| --- | --- | --- |
| `L:participants.ts:148-156` | imports `cynapse/sqlite-warning` | Delete. The export is gone, and because the import sits inside a `try` (`168-172`), cynapse would be switched off silently. |
| `L:participants.ts:139-142`, `173` | `resolveDbPath` | `resolveStorePath`; the file is now `cynapse.dna`. |
| `L:participants.ts:44-84` | sync `registerParticipant`, `participants`, `renameParticipant`, `retireParticipant` | `await` each. |
| `L:participants.ts:77` | `p.status !== 'live'` | `'active'`. Unchanged, it would retire nothing. |
| `L:participants.ts:111-135` | sync `getChannelBySubject`, `close` | `await` both. |
| `L:participants.ts:193` | `hub.withLock` around the sync | `withLockAsync`. Other commands give up on the lock after 5 s, so time a full sync. |
| `L:participants.ts:181-199` | silent when cynapse is absent | Also treat `no_dna` as absent (N42). |
| `L:participants.ts:22` | says the participant id is UUIDv5 of the key | DNA mints it. |
| `L:participants.test.ts:4`, `23`, `187`; `vitest.config.ts` | `openStore({path: ':memory:'})`, `live` | A temporary store file, `active`, and `dna` installed in CI. |

Old SQLite data is not imported (ADR-0015).

Moving mail itself, which neither does yet, also means:

- cyberlegion's `MailboxStore` is synchronous (`L:store/store.ts:188-202`), so `send`, `inbox`, `ack` and cyberfleet's `plan`, `ask` and `jump` all become async.
- `F:jump.ts:95` recognises a message id as 13 digits, a dash and 6 hex characters. DNA ids look like `7f3k9m2q/1042`.
- Skills and personas that spell out `cyberlegion mail ... --thread` keep working only if cyberlegion keeps that command surface over cynapse.

## What to do first

1. Settle the version and packaging: publish as `0.2.0`, and get `dna` installable (N44). Then fix `L:participants.ts`, the only live integration.
2. Decide how a caller-chosen thread works (N28). It blocks `mail --thread`, briefs and `sessions ask`.
3. Write down the inbox convention: ack is `cynapse.handled`, and replies go to the sender's address channel (N23, N29). Then give `wait` a sender filter (N30).
4. Add one inbox query that returns unhandled entries without loading whole channels, and time it with the `dna` service cold and warm (N38, N40).
5. Keep wake, presence and leases in cyberlegion (N13, N14, N19, N20).
