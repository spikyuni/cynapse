---
status: draft
---

# Design review: inconsistencies and gaps in cynapse's design

Companion to [`spec.md`](./spec.md). Found by reading cynapse's ADRs 0001–0014, its code and open
issues against cyberlegion, cyberfleet, civitas (`spikyuni.github.io` decisions), SDD, cyber-mux,
cyber-truss, DNA and uni-agent-kit.

Labels are stable. `I` is an **inconsistency** (two sources say different things). `M` is
**missing** (a neighbour needs it, or the design promises it, and nothing defines or builds it).
Each entry gives the evidence and a recommendation. Severity: **high** blocks a neighbour or is
expensive to undo; **med** causes drift; **low** is bookkeeping. **Closed** entries keep their label
and say what settled them.

Rechecked on 2026-12-23 against cyberfleet ADR-0029 and ADR-0030 and its ship-crew plan, and on
2026-12-24 against the build on DNA (ADR-0015, branch `feat/on-dna`, not released). [What the
rebuild changes](#rebuild) lists the entries it touches. Entries below still describe 0.1.0.

Paths are relative to `~/code/cyberuni/` unless they start with `cynapse/`.

## Summary

| Label | Severity | One line |
| --- | --- | --- |
| [I1](#i1) | closed | Who owns presence: the runtime |
| [I2](#i2) | med | "Lease" means several things; cynapse's planned one is a coordination claim |
| [I3](#i3) | low | Project address key: cynapse has no project concept; civitas 0004 still says it does |
| [I4](#i4) | med | `--wake` and `--membership fixed` are stored and never acted on |
| [I5](#i5) | low | Who owns waiting: cyberlegion `mail await` or `cynapse entry wait` |
| [I6](#i6) | closes with 0.2.0 | `0.1.0` is declared a frozen contract while three breaking changes are queued |
| [I7](#i7) | closes with 0.2.0 | `cynapse.awaiting-reply` is a listed contract type that no code defines |
| [I8](#i8) | closes with 0.2.0 | `parent`, `subject` and `kind` each name two things |
| [I9](#i9) | med | Org and repo drift: `spikyuni/cynapse` versus `cyberuni/cynapse` |
| [I10](#i10) | low | Status text is stale in four places |
| [I11](#i11) | med | "Ledger", "combat log" and "mail" mean different things in different repos |
| [I12](#i12) | med | cyberlegion `ack` is per message; cynapse read state is a forward-only cursor |
| [I13](#i13) | med | Anyone can delete, so an audit record can be lost |
| [I14](#i14) | med | Boundary pressure: state records used for facts another store could hold |
| [I15](#i15) | med | Who registers roles and humans, and as what kind |
| [I16](#i16) | low | ADR supersession is not marked on the superseded ADR |
| [I17](#i17) | high | `CYNAPSE_PARTICIPANT` is cynapse's identity channel; no runtime sets it |
| [I18](#i18) | low | "Hub" names two different things |
| [I19](#i19) | low | cynapse's own fixtures model other projects' domains |
| [I20](#i20) | closed | Which channel-identity scheme applies: subject key or anchor |
| [I21](#i21) | low | "Claim" names several things |
| [M1](#m1) | med | No wait across channels |
| [M2](#m2) | med | No way to manage members after create, or to ask whom to ring for a channel |
| [M3](#m3) | high | No strict identity or sender attribution |
| [M4](#m4) | low | Coordination claims: no TTL, exclusivity, fencing or compare-and-set (deferred) |
| [M5](#m5) | med | No recipe for a ship queue or a subject-less work channel |
| [M6](#m6) | med | No registry, validation or thread type for consumer-defined types |
| [M7](#m7) | med | `cynapse.published` is wanted and unbuilt; guide and compose are deferred |
| [M8](#m8) | med | No versioning policy; error codes incomplete |
| [M9](#m9) | med | No maintenance: backup, integrity check, retention, durability setting |
| [M10](#m10) | low | `search` is not in the CLI; no edit-an-entry |
| [M11](#m11) | high | Several sessions acting as one handle are undefined |
| [M12](#m12) | med | No design for the hub, offline writers or access control |
| [M13](#m13) | closes with 0.2.0 | No mention concept, though cyberfleet relies on `@handle` to ping |
| [M14](#m14) | med | The plugin ships no skills; `init-cynapse` is unbuilt |
| [M15](#m15) | med | No behavioral spec, control-flow graph or scenario suite exists |
| [M16](#m16) | closed | No path to import existing cyberlegion mail |
| [M17](#m17) | high | No confidentiality model for sensitive channels |
| [M18](#m18) | closed | Folded into M2 |

## <a id="rebuild"></a>What the rebuild changes

| Label | On DNA |
| --- | --- |
| I6 | One breaking release, 0.2.0. cyberlegion's `^0.1.0` leaves it out |
| I7 | A pending answer is the field `awaits` of an entry, listed by `awaiting`. The state record kind goes |
| I8 | Renamed: `anchor` for a branch, `participant` and `type` on a state record |
| I12 | Partly. A wait ends for one participant, when they answer or mark it handled. The read cursor still only moves forward |
| I13 | Smaller. Retracting is undoable, and DNA records who did it. An erase still removes a decision's words, by anyone |
| M1 | Partly. A reply is found in any channel. Waiting for anything at all is still not there, though DNA can do it |
| M4 | A claim that runs out was tried on DNA and works. cynapse has no command for it yet |
| M9 | `dna store copy` and `dna store check` back a store up and check it. Retention is still unused |
| M10 | Editing is built. `search` is still not a command |
| M11 | Unchanged: sessions that act as one participant share one cursor |
| M12 | Waits for DNA's design for sharing between machines |
| M13 | Built: `mentions` on an entry. A mentioned participant follows the thread, also in a channel they are not in |
| M16 | Nothing is imported. The owner ruled this for cynapse's own old store |
| M17 | Unchanged. The store is one file that DNA lets only its user open |

---

## Inconsistencies

### <a id="i1"></a>I1. Who owns presence (closed)

The runtime does. cynapse keeps a registration status (`live` or `retired`) that the runtime asserts,
and never measures whether a session is alive (ADR-0013 §8, civitas 0002).

`AGENTS.md`, `CLAUDE.md`, ADR-0002, ADR-0011 and ADR-0013 were corrected in `50dd3c0`. Renaming `live`
to `active` belongs to #72.

### <a id="i2"></a>I2. "Lease" means several things (med)

1. cynapse ADR-0006: a lease is a state record with TTL, exclusive flag, path patterns, `released_ts`, orphan repair, modelled on mcp_agent_mail. Not built (#80 "leases with read-time expiry").
2. Civitas 0002: "Coordination claims live in cynapse. **Ownership leases live in the runtime.**" and "cynapse's planned lease … is built as a claim." cynapse's docs were not updated to say "claim".
3. cyberlegion ADR-0033 `service/lease`: a fenced reservation with `generation`, expiry and holder, kept in the hub.
4. `uni-agent-kit/packages/agent-harness/src/worktrees/lease.ts`: an exclusive-created git `locked` file holding `{library, leaseId, holder}`.
5. `state set --kind lease` today is a free string with no behavior.

**Decided.** Ownership leases, such as (3), belong to the runtime (civitas 0002, cyberfleet ADR-0030 §3).
cynapse's planned record is a **coordination claim**: advisory, with a TTL and path patterns. Both
`AGENTS.md` files (cynapse and cyberlegion) say so. No consumer uses one yet, so it is not needed now
rather than rejected (M4).

**Still open.** ADR-0006, #80 and the docs site still say "lease" for the claim. Rename them when the
claim is next touched. See I21 for the word "claim".

### <a id="i3"></a>I3. Project address key (low)

- Civitas 0004: project addressing lives in cynapse, derived from the git common directory. `cynapse/AGENTS.md` repeated this until it was removed.
- ADR-0013 §9: a repository's address channel is keyed by the forge's native id. Nothing in it derives anything from git.
- cyberfleet ADR-0030 §2 and §7: cyberfleet owns projects through its ship registry, and the handle is the participant's key. It supersedes both of those clauses of civitas 0004.
- No cynapse source file has a project concept. The word appears only as an example of something an address channel can be keyed by.

**What would cynapse gain from knowing about projects?** Nothing found. Each job the concept was meant
to do is already done without it:

| Job | What does it |
| --- | --- |
| Two sessions meet in one channel for a repository | The repository is a subject, keyed by the forge's native id |
| Send to a project's Captain | The handle, `cyberlegion/captain` |
| Key the Captain's lease | The runtime takes the handle as an opaque string |
| A repository with no remote, or a grouping only one tool knows | That tool passes its own store name and id, such as `cyberfleet` and the ship's id; `channelKey` accepts any store name |
| List every channel of a project | The consumer that defines the project keeps the list, or tags the channels |

Knowing about projects would cost something. cynapse would have to pick one definition (a clone, a
repository, a monorepo package, or several repositories), and the git common directory picks the clone,
so two clones of one repository would never meet.

**Decided.** cynapse has subjects, not projects.

**Still open.** Civitas 0004 needs its two clauses marked superseded.

### <a id="i4"></a>I4. Traits that do nothing (med)

- `--wake`: ADR-0005 lists "whether members are woken" as a trait and ADR-0013 keeps it as advice to the runtime. Civitas 0001 says it is not built. The CLI help says "wake members when an entry lands", which cynapse never does. No runtime reads it.
- `--membership fixed`: stored, and never enforced. `addMember` works the same on a fixed channel, and a non-member can post to it.
- cyberfleet's plan notes that both are "stored but not acted on." ADR-0030 §4 decides waking by mention (M13), not by channel.

**Recommend.** Remove both in the breaking release (I6), with a note on ADR-0005 and ADR-0013. `dev seed`
sets both and needs updating. Add either back when a consumer needs it and something acts on it.

### <a id="i5"></a>I5. Who owns waiting (low)

- cyberlegion #153: `mail await` "stays in cyberlegion, built on `changes(since)` and entry reads."
- cyberfleet ADR-0024 §5 had roles block on `cynapse entry wait` on their address channels. ADR-0030 removed role inboxes, and a mention now wakes the session.

Both commands poll the same calls, but no role depends on waiting any more.

**Recommend.** Keep `entry wait` for a reply in one thread. Whether `mail await` becomes a thin caller is
cyberlegion's choice in #153.

### <a id="i6"></a>I6. A frozen contract with breaking changes queued (high)

- ADR-0013 item 6: from `0.1.0`, the `Store` interface, `--json` shapes and `cynapse.*` types are public, and changing them "is a breaking change."
- Queued: async `Store` (#71), renamed terms (#72), regrouped verbs (#75), stable error codes (#77), strict `--as` (#81), moving dev/CLI internals out of main exports (#78).
- cyberlegion calls the `Store` **synchronously** and pins `^0.1.0`; cyberfleet's plan mitigates with one adapter module and `^0.2.0`.
- For `0.x` caret ranges, `^0.1.0` already excludes `0.2.0`, so each break strands cyberlegion until it upgrades.

**Recommend.** Land #71, #72 and #77 in one release, announce it in the changelog as the last pre-1.0 break, and publish a deprecation window for the old names. See M8.

### <a id="i7"></a>I7. `cynapse.awaiting-reply` (low)

ADR-0013 item 6 lists `awaiting-reply` among "the `cynapse.*` entry types this ADR adds" and part of the public contract. It is a **state record kind** (`kind: cynapse.awaiting-reply`), not an entry type, and no source file defines it (state `kind` is a free string). The ADR's "Built" list omits it.

**Recommend.** Either export a constant and reserve the kind (like `HANDLED_TAG`), or remove it from the contract list.

### <a id="i8"></a>I8. Words that name two things (high)

| Word | First meaning | Second meaning |
| --- | --- | --- |
| `parent` | The entry a reply answers (ADR-0003) | The anchor entry a child channel branches from (ADR-0004) |
| `subject` | What a channel is about (ADR-0010, `SubjectId`) | The participant a state record waits on (`--subject`); also cyberlegion's mail subject line |
| `kind` | Participant kind (`agent`, `human`, `service`) | State record kind; channel kind (address, work) |
| `owner` | An address channel's owner | cyberlegion's "standing owner" and "owner mailbox" |

Issue #72 plans `subject`→`participant`, `kind`→`type`, `parent`→`anchor`, but cyberfleet's checkpoint says to write nothing against current flags until it lands.

**Recommend.** Do #72 before more consumers appear. In the same pass fix the `owner` clash by naming cyberlegion's concept "standing role".

### <a id="i9"></a>I9. Org and repo drift (med)

- The repository is `spikyuni/cynapse` (HEAD `68b25c7`, `package.json` `repository`).
- Still pointing at `cyberuni/cynapse`: `readme.md`, `knip.json`, `AGENTS.md`, `channel-key.ts`, `cli-error.ts`, `packages/cynapse-gui/{README,CHANGELOG}.md`, and ADR links.
- `cynapse gui` says it "needs `@cyberuni/cynapse-gui`" while the CLI package is unscoped `cynapse`.
- Civitas links use `cyber-civitas.github.io`; the content now lives under `spikyuni.github.io`.
- cyberlegion and cyberfleet link `cyberuni/cynapse` issues (#30, #60, #75).

**Decided (owner):** the org is `spikyuni`, the GUI package is `@spikyuni/cynapse-gui`, and the ADR links change too.

**Done in this repo** (`b459e3f`, then the link commit): package scope, code, tests, seed data, docs, ADRs and research notes now say `spikyuni/cynapse`. Left as history: the two `CHANGELOG.md` files. The private docs site package `@cyberuni/web` is now just `website`.

**Still open.** Links in cyberlegion, cyberfleet and civitas still say `cyberuni/cynapse`, and civitas links use `cyber-civitas.github.io`. The old `@cyberuni/cynapse-gui` name, if it was ever published, needs deprecating on npm. GitHub redirects keep old issue links working after a transfer, so only code and docs need the edit.

### <a id="i10"></a>I10. Stale status text (low)

- ADR-0008 "Not built yet"; ADR-0010 and ADR-0011 "Not built yet" (true), but ADR-0013 Context still says "npm has only `0.0.0`" and "no `participant` CLI command."
- ADR-0009 Consequences: "the schema has no version" (migrations now exist).
- Civitas `components.md`: "published 0.1"; cyberfleet ADR-0023:167: "cynapse has no release yet."
- cyberlegion `apps/web/.../concepts/mail-model.md`: cynapse "at the scaffold stage."
- Issue #60 is closed and ADR-0014 is built, yet cyberlegion's participants README still says stage 3 is "blocked on #60."

**Recommend.** Accepted ADRs are not rewritten, so correct the *neighbours* and keep ADR Status lines current only for the "Built:" paragraph.

### <a id="i11"></a>I11. "Ledger", "combat log", "mail" (med)

- ADR-0002: cynapse owns "ledgers of what happened." SDD's ledger and combat log are **git-tracked, sharded JSONL that must survive branches** and meet a safe-to-publish floor. ADR-0007 says raw conversation never goes into a repository, and calls SDD's combat log "a candidate to move onto a cynapse stream."
- These requirements conflict. A cynapse channel is outside the repo and has no branch semantics; SDD's value is that the record travels with the branch. cyberfleet's checkpoint (R2) says the mission ledger moves; ADR-0029 says SDD is retiring the graph and its move is "a separate question." Hypothesis HY01 is untested.
- "Mail": ADR-0002 says "mail is not a separate concept"; cyberlegion has a "mail plane" and commands.

**Recommend.** Write down which SDD records move and which stay. Until then, drop the combat-log sentence from ADR-0007's consequences. Use "message" in cynapse prose and keep "mail" as a cyberlegion CLI term.

### <a id="i12"></a>I12. Ack versus cursor (med)

cyberlegion: `ack` is the **only** command that changes read state, per message; two concurrent acks give exactly one success; `delete` works on read and unread mail. cynapse: read state is a per-reader cursor that only moves forward; `handled` is a tag that only the **address channel owner** may set (ADR-0013 §5).

Gaps: reading message 7 without having read message 5; acking out of order; a non-owner recipient marking something handled (for example a role's inbox read by a stand-in session); concurrent handlers.

**Recommend.** Say plainly in the spec that cynapse has no per-message read state, only "up to here" plus owner-set `handled`. Check that `appendUnless` (compare-and-set on append) is enough for the "exactly one handler" case or add compare-and-set to tags.

### <a id="i13"></a>I13. Anyone can delete an audit record (med)

- ADR-0014: "There is no permission check" on deleting entries or channels; `--as` is a claim.
- Cyberfleet `design/authority.md:56`: "Authority records live in cynapse, in the channel and its metadata." Its model says "the channel holds the audit record, never the authority."
- Only `cynapse.*` entries are undeletable, and consumer decision entries (`sdd.decision`, `delegation.record`) are not.
- cyberlegion #154 (`mail send` stamped another live unit as the sender) is fixed. cyberlegion #153 dropped authenticated `--as`; cynapse #81 asks for a strict mode.

So anyone willing to claim an identity can tombstone the record of a decision, and the tombstone logs the
claimed name. This loses audit, not authority: authority comes from the Council's own words, relayed as
turns, and never from a stored entry.

**Recommend.** Decide whether the tombstone log is enough audit (ADR-0014 argues yes) and say so in cyberfleet's authority doc. Offer a per-type protection (an entry type can be marked non-deletable by its channel's owner) if cyberfleet needs more. See M3, M17.

### <a id="i14"></a>I14. Boundary pressure on state records (med)

ADR-0011: use cynapse's store "only where no external store fits." cyberfleet ADR-0029 puts blocking links and cross-repo ordering in state records "where the tracker cannot" and the Operator's graph writes there too. That is allowed, but ADR-0010 also says relations are metadata on both ends in their own stores, and DNA says "write through, keep no copy."

**Recommend.** Add a test to the spec for any new state kind: "which store would hold this if cynapse did not, and why can it not?" Record the answer in the ADR that adds the kind.

### <a id="i15"></a>I15. Who registers roles and humans (med)

- ADR-0013: a unit registers itself only by omitting `registeredBy`, and then must be a `service`; `registeredBy` names a `service`.
- cyberlegion registers units as `agent`, with the hub (a `service`) as registrar; it explicitly does **not** mirror standing owners or service endpoints (`participants.feature`).
- cyberfleet needs roles (`<ship>/captain`), a human (`COUNCIL`) and ship handles as participants (ADR-0030: "cynapse holds the handles as participants"). Nothing registers them, and the key shape for roles differs (`cyberlegion:role/reviewer` in ADR-0013 versus a ship-derived handle).
- ADR-0013 need 7 says several humans "fit as-is," but `addParticipant` is implicit, and `#ensureParticipant` still creates unknown `--as` values as agents.

**Recommend.** State in the spec who may register which kind, and what key namespace each registrar uses. Make `--as` strict by default (#81) once the registrars exist.

### <a id="i16"></a>I16. Supersession bookkeeping (low)

ADR-0011 "supersedes the Decision section of ADR-0002," but ADR-0002's Status still reads "Accepted." ADR-0012 amends ADR-0004, ADR-0010 amends ADR-0005, ADR-0014 supersedes the "seq ranges" sketch in ADR-0006, and none of those ADRs carries a pointer forward. `docs/adr/README.md` has no status or supersession column. Readers of ADR-0002 see the list that ADR-0011 corrected (change feeds, presence).

**Recommend.** Add "Superseded in part by ADR-00NN" lines to the older ADRs' Status (the one permitted edit) and a status column to the index.

### <a id="i17"></a>I17. The identity channel nobody sets (high)

- cynapse reads the acting participant from `--as` or `$CYNAPSE_PARTICIPANT`.
- cyberlegion identifies a unit by `CYBERLEGION_AGENT_ID`, `CYBERLEGION_ROOT` and pane env. `CYNAPSE_PARTICIPANT` appears in none of cyberlegion, cyberfleet, SDD or their specs.
- ADR-0013 item 7 requires passing `$CYNAPSE_HOME` to launched agents but says nothing of `$CYNAPSE_PARTICIPANT`.
- A launched agent that calls `cynapse` without `--as` therefore has no identity, or is created as a new agent named after its id.

**Recommend.** Add the environment contract to the spec: both variables are set by whatever launches an agent, and the participant id (not the name) is the value. Add a cyberlegion scenario that checks the spawn environment.

### <a id="i18"></a>I18. "Hub" (low)

ADR-0003 and ADR-0007 use "hub" for the future sync owner of `seq`. cyberlegion's hub is a directory (`~/.agents/cyberlegion`) with a lock and a registry, and the "hub" is also a `service` participant that registers units. Two hubs sharing a machine will be confusing.

**Recommend.** Call cynapse's future one the "sync hub" or rename cyberlegion's.

### <a id="i19"></a>I19. Fixtures model other projects (low)

`cynapse-gui/src/core/fixture.ts` and `dev seed` model an "SDD mission graph," an `sdd.mission-ledger` convention, an "epic" and a "Fleet operator" (cyberfleet checkpoint R4). That ties examples to terms cyberfleet is dropping, and can mislead readers about what cynapse defines (ADR-0005: it defines none).

**Recommend.** Rename the seeded types to a neutral namespace (`example.*`).

### <a id="i20"></a>I20. Two channel-identity schemes (closed)

ADR-0012 says every channel is keyed by its subject, while a branched channel's id is `UUIDv5(anchor entry id)`.

**Decided.** Both stay, and which one applies follows from what the channel is about:

- Something that exists elsewhere, such as an issue or a repository: key it by the subject.
- A branch of a conversation: key it by the anchor entry.

This is the default and not a restriction. A branch may gain a subject later, as when a side discussion
becomes an issue: `addSubject` adds the key as an alias, the channel keeps its id, and `channel resolve`
then finds it by the subject.

### <a id="i21"></a>I21. "Claim" names several things (low)

1. A coordination claim: "I am working on these files" (I2, M4).
2. A session claiming to act as a participant (ADR-0013 need 2, cyberlegion `unit claim`).
3. An unverified identity: "`--as` is a claim" (ADR-0014).
4. Taking a mission from the graph (`sdd.graph.claim` in `dev seed`).

**Recommend.** Use "claim" only for the first. Say a session "acts as" a participant, `--as` is
"unverified", and a mission is "taken".

---

## Missing

### <a id="m1"></a>M1. Wait across channels (med)

`entry wait` covers one thread. cyberfleet G6 asks for `unread --wait` or `changes --wait` to block until
anything arrives for a participant. Useful, and no longer blocking: ADR-0030 removed role inboxes and a
mention wakes the session (I5).

### <a id="m2"></a>M2. Members after create, and whom to ring (med)

`addMember` exists; there is no remove and no CLI verb for add outside `channel create`. cyberfleet G7
cites #75, which is now "regroup CLI verbs," so the request is not tracked. Needed:
`channel member add|remove|list`, with role changes written as entries.

The list should also answer what a runtime asks before waking anyone (formerly M18): each member's
registered participant, and who registered it. The calls exist separately today, and no single call or
recipe joins them.

### <a id="m3"></a>M3. Strict identity and sender attribution (high)

#81 (strict `--as`), cyberlegion #154 (spoofed sender), cyberfleet G8. No design says what "strict" means: registered names only? only ids? a runtime-signed token? ADR-0013 defers real checks to the hub.

### <a id="m4"></a>M4. Coordination claims (low, deferred)

Deferred until a consumer needs one; #80 stays open.

Designed in ADR-0006, unbuilt (#80). Missing from the design: how expiry works with no daemon ("read-time expiry" in #80), a fencing token, compare-and-set on `setState` (#79), an owner for orphan repair, and how it differs from cyberlegion's service lease (I2).

### <a id="m5"></a>M5. Channels with no obvious key (med)

- **A ship's queue channel.** It must not collide with the repository's address channel. ADR-0030 leaves its key open.
- **A work channel with no external subject**, such as a prompt with no issue. cyberfleet's plan puts it off its critical path.

A project address and two clones of one repository were listed here. ADR-0030 settles both (I3).

**Recommend.** Document one recipe for both: a consumer keys the channel under its own store name, such as
`cyberfleet` with `<ship>/queue`. `channelKey` accepts this today, and a test should show that two callers
derive the same channel.

### <a id="m6"></a>M6. Consumer types (med)

ADR-0005 makes types consumer-defined, so cynapse cannot validate payloads. Missing: how a consumer declares its types (cyberfleet F3 needs `delegation.record`, `pod.report`, `pr.ready`, `trunk.moved`, `pr.escalation`, `fleet.dispute`), a collision check between namespaces, and a **thread type** carried on the anchor entry (cyberfleet R9, `design/lifecycle.md:78`). Also #76: opening a subject's channel with another type silently keeps the first.

### <a id="m7"></a>M7. `cynapse.published`, guide and compose (med)

ADR-0010 and ADR-0011 are accepted and unbuilt. They hold three pieces with different urgency:

- **`cynapse.published` (med):** the record that something was written back to its own store. cyberfleet ADR-0023 §3 depends on it. Its shape becomes a contract the day it ships.
- **"Blocked by" links across stores (low):** cyberfleet's plan needs them only across GitHub organizations, where sub-issues are not supported.
- **Guide and compose (deferred):** no consumer asks for a composition API or a merged change feed.

### <a id="m8"></a>M8. Versioning and errors (med)

No policy says what a minor version may break while `0.x`. #77 (stable codes for every error) is open; only exit codes 3, 4 and 5 are defined besides generic failure and usage. A runtime branching on a code needs the whole list.

### <a id="m9"></a>M9. Operations (med)

Backup, integrity check, vacuum, export (#86); a `synchronous = FULL` setting (#88); the `retention` trait is stored but unused (#87); indexes and batching for large stores (#83). ADR-0014 requires erased bytes to leave the WAL (#67 closed), but there is no test for backups taken before a delete.

### <a id="m10"></a>M10. Search and edit (low)

`search` is in `Store` but not in the CLI (#85); editing an entry as a folded append is requested (#62). Output budget flags (#84) and participant names in text output (#82) are also open.

### <a id="m11"></a>M11. Many sessions, one handle (high)

cyberfleet ADR-0030 §1 and §4 make this intended: "any number of sessions may act as one handle," and a
mention wakes every live one. A lease fences writes and does not route.

Not defined: the read cursor belongs to the participant, so two sessions acting as one handle share it, and
one can mark the other's messages as read. Nor whether `handled` needs a holder.

### <a id="m12"></a>M12. Hub, offline writers, access control (med)

ADR-0003: entries from an offline writer "wait without a `seq`"; "that flow isn't built." ADR-0007: a hub beyond one machine, NATS or Dolt "not adopted." ADR-0014: deletes must travel as log entries. Without it, the "channel is the unit of access control" claim has no mechanism (I13, M17).

### <a id="m13"></a>M13. Mentions (med)

ADR-0030 §4: a mention is a ping. The runtime wakes every live session acting as the handle, and starts one
only when the post needs an answer. cynapse has no mention concept (not in ADR-0005 or ADR-0013, nor in the code).

**Recommend.** An entry field, `mentions: [participantId]`, so `unread` can surface it and no runtime parses
text. cynapse records the mention; the runtime does the waking.

### <a id="m14"></a>M14. The plugin ships nothing (med)

`plugin.json` and the vendor manifests exist; `skills/` does not, and `init-cynapse` (ADR-0008) is unbuilt. `cynapse setup status|route|materialize|agents-md`, `.agents/cynapse.json`, and stamps are described and not coded. No SDD role-map or hook anywhere expects cynapse (the only install paths are cyberlegion's optional peer dependency and `npm i`).

### <a id="m15"></a>M15. No behavioral specs (med)

This is the first spec directory. There is no control-flow graph, no scenario map and no `.feature` suite for any capability; the oracle today is ADR prose and `*.test.ts`. Draw the CFGs for the four flows listed in `spec.md` first.

### <a id="m16"></a>M16. Moving existing mail (med)

cyberlegion stage 2 and 3 move traffic and retire the hub mailboxes. Nothing defines whether existing mail is imported, left to expire, or abandoned, how a `<epochMs>-<hex>` id maps to a UUIDv7 (and to a `seq`), or what happens to an owner mailbox's unread set. ADR-0013 leaves the plan to cyberlegion.

### <a id="m17"></a>M17. Confidential channels (high)

cyberfleet puts authority records and escalations in cynapse "never on a public tracker." The database is a single local file readable by every process of the user, with no per-channel access control. Nothing says whether that is acceptable (local trust), whether channels can be encrypted, or what happens when the hub arrives (M12).

### <a id="m18"></a>M18. From channel to runtimes (closed)

Folded into [M2](#m2).

---

## Suggested order

1. **The rebuild on DNA**, released as 0.2.0. It closes I6, I7, I8 and M13. I4 and M8 should land with it.
2. **I17, I15, M3**: the identity contract. The build already refuses names nobody registered (F8 of its review).
3. **M15**: the behavioral nodes, now that the store they describe is settled.
4. **M2, M5, M7** (`cynapse.published` only), then the rest of **M1**: what cyberfleet needs to call cynapse directly.
5. **I2, I3, I9, I21**: one docs pass over terms and links.
6. **M11, M17, I13**: shared handles and confidentiality. Each needs a decision before code.

Deferred until a consumer needs them: **M4**, and guide and compose in **M7**.
