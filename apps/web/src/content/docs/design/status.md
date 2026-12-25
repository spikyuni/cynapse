---
title: Status
description: "What works today, what is accepted but not built, and what is still proposed, so no page promises an unbuilt feature as working."
---

cynapse is a prototype. The core model works on one machine. `0.1.0` is released and keeps
its store in SQLite; `main` keeps it in DNA and is not released yet. Most of the network
around the core is designed and not yet built. Status as of December 2026.

| Word | Meaning |
| --- | --- |
| **Built** | The code is on `main`. It is in the `0.1.0` release unless the row says "added after 0.1.0", though `0.1.0` keeps it in SQLite. |
| **Accepted, not built** | The decision is recorded in an accepted ADR. The code doesn't exist. |
| **Proposed** | An open issue or proposed ADR describes it, and it may still change. |

## The core model

| Part | Status | Page |
| --- | --- | --- |
| Channels: stable ids, renameable handles, aliases, anchors and child channels | Built | [Channels](/cynapse/concepts/channels/) |
| Entries: ids minted by DNA, order of recording, append made safe by a key | Built | [Entries](/cynapse/concepts/entries/) |
| Threads: `parent` and `root` | Built | [Entries](/cynapse/concepts/entries/#threads) |
| Read cursors and `unread` | Built | [Read state](/cynapse/concepts/read-state/) |
| Namespaced types and tags, tags added and removed later | Built | [Types, tags and traits](/cynapse/concepts/types-tags-traits/) |
| Traits | Recorded, not acted on | [Traits](/cynapse/concepts/types-tags-traits/#traits) |
| State records and lifecycle | Built | [State and lifecycle](/cynapse/concepts/state-and-lifecycle/) |
| Views (saved filters) | Built | [Views](/cynapse/concepts/views/) |
| The briefing, `channel show` | Built | [Channels](/cynapse/concepts/channels/#the-briefing) |
| Conditional append (a "happens at most once" write), `appendUnless` | Built, in the library only | [Store](/cynapse/api/store/#appendunlessref-input-unless) |
| Retracting and erasing an entry, deleting a channel | Built (ADR-0015), added after 0.1.0 | [Entries](/cynapse/concepts/entries/#retracting-and-erasing) |
| Editing an entry's body | Built, added after 0.1.0 | [`entry edit`](/cynapse/cli/entry/#cynapse-entry-edit) |
| Awaited replies and `awaiting`, mentions | Built, added after 0.1.0 | [Entries](/cynapse/concepts/entries/#awaiting-a-reply) |
| Leases | Accepted, not built | [State and lifecycle](/cynapse/concepts/state-and-lifecycle/#leases-planned) |
| Distilled view as the default once reconciled; retention | Accepted, not built | [State and lifecycle](/cynapse/concepts/state-and-lifecycle/#cleanup-is-a-state-not-a-deletion) |

## Storage and tooling

| Part | Status | Page |
| --- | --- | --- |
| The store on DNA | Built (ADR-0015), added after 0.1.0; waits for a DNA release | [Storage](/cynapse/concepts/storage/) |
| The CLI with `--json`, stable error codes and exit codes | Built | [CLI](/cynapse/cli/) |
| A next step (`help`) on every CLI error | Built, added after 0.1.0 | [CLI](/cynapse/cli/#errors) |
| The library: `openStore` and the `Store` interface | Built; a public contract since 0.1.0 | [Library API](/cynapse/api/) |
| `cynapse dev seed`, `dev load-test`, `cynapse gui` | Built | [`dev`](/cynapse/cli/dev/), [`gui`](/cynapse/cli/gui/) |
| Sharing between machines, offline writers | Not designed yet; waits for DNA | [Storage](/cynapse/concepts/storage/#beyond-one-machine-planned) |
| Agent plugin skills | Not shipped | [Install](/cynapse/getting-started/install/#optional-extras) |

## Messaging and subjects

| Part | Status | Page |
| --- | --- | --- |
| Work and address channels keyed by subject: kinds, owners, alias keys, `registerAddress` | Built (ADR-0012). A free-string `--key` still works | [Subjects and channel kinds](/cynapse/concepts/subjects/) |
| Participant registry, `resolveAddress`, retirement | Built (ADR-0013). Only registration creates a participant, added after 0.1.0 | [Participants](/cynapse/concepts/participants/#registration) |
| Messaging reads: followed threads in `unread`, `excludeTags` and `excludeAuthors`, `entry wait` | Built (ADR-0013) | [Messaging](/cynapse/concepts/messaging/) |
| The change token, `changes` | Built (ADR-0013) | [Messaging](/cynapse/concepts/messaging/#knowing-that-something-arrived) |
| Owner-only `cynapse.handled` on address channels | Built (ADR-0013) | [Messaging](/cynapse/concepts/messaging/#seen-versus-handled) |
| The boundary with a runtime | Accepted (ADR-0013). It says what stays with the runtime, so cynapse has nothing to build for it | [cynapse and the runtime](/cynapse/design/runtime/) |
| Reference shorthand such as `gh:spikyuni/cynapse#12` | Built as free-form text rendered as a link | [Refs](/cynapse/api/refs/) |
| Subjects and relations across stores | Accepted, not built (ADR-0010) | [What cynapse stores](/cynapse/design/scope/#a-network-of-subjects) |
| Guide and compose; write-back; `cynapse.published` | Accepted, not built (ADR-0011) | [What cynapse stores](/cynapse/design/scope/#guide-and-compose) |
| Routing kinds, prefixed conventions, `init-cynapse`, stamps | Accepted, not built (ADR-0008) | [Decisions](/cynapse/design/decisions/) |
