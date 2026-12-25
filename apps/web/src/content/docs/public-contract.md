---
title: Public contract
description: "What a runtime may depend on from the first 0.x release (the Store interface, the exports, the --json shapes, the reserved names, the error and exit codes, and $DNA_STORE) and what counts as a breaking change."
---

A runtime such as cyberlegion depends on cynapse from its first release that is not
`0.0.0`. This page lists what that release promises. From then on, changing anything
listed here is a **breaking change**.

cynapse is still on `0.x`. Under semver, a breaking change in `0.x` raises the minor
version (`0.1.x` to `0.2.0`), and the release notes mark it as breaking. A runtime pinned
to `^0.1.0` gets fixes and additions but no breaking change.

The library is the contract, and the CLI is a projection of it (ADR-0013, "Integration
contract"). A runtime on Node calls the `Store` interface in process. Agents call the CLI,
whose `--json` output has the same shapes the library returns.

The lists below are checked against the source by `packages/cynapse/src/public-contract.test.ts`,
so the page cannot drift from what ships.

## The `Store` interface

`Store` in `src/store/types.ts` is the contract, with every type it takes or returns
([Store](/cynapse/api/store/), [Types](/cynapse/api/types/)). Every method is async. Get one
with `openStore`; the class behind it is internal.

cynapse keeps its store in [DNA](https://github.com/cyberuni/dna) (ADR-0015), so it needs the
`dna` program. Without it, or with one that is too old, a call fails with `no_dna` or
`dna_too_old`, and the error's `help` names the command that fixes it. How cynapse lays its
data out in DNA is not part of the contract.

A store written by cynapse 0.1 (`cynapse.db`) is not read and not changed.

## Naming participants

Nobody is created by being named. `registerParticipant` (`participant register`) is the only
way in, and creating a human or an agent takes a service as its registrar.

The library takes a participant's **id** everywhere: authors, owners, members, `awaits`,
`mentions`, author filters and `unreadFor`. An id the store does not know fails with
`not_found`. A stored view and a state record hold ids.

The CLI takes an exact id or a name, for `--as`, `$CYNAPSE_PARTICIPANT` and every participant
argument or flag. An exact id wins, retired or not. Otherwise it is the one active participant
of that name: several fail with `ambiguous_address`, and none with `unknown_address`.
`participant resolve` and `entry send` find only active participants, and match an address
handle or alias too. A registrar registers itself with `participant register --self`, which
needs no `--as`.

## Exports

The runtime exports of `cynapse` (`src/index.ts`). Every exported type is in the contract
too, as it is re-exported from `src/store/types.ts`, `src/channel-key.ts`, `src/output.ts`,
`src/refs.ts`, `src/store/open.ts` and `src/dev/seed.ts`.

The package also has an entry point of its own, `cynapse/refs` (`renderRef` and `RenderedRef`).

| Export | What it is |
| --- | --- |
| `openStore` | Opens the store at `resolveStorePath()` or a given path. |
| `resolveStorePath` | The user's DNA store: `$DNA_STORE`, else `~/.local/share/dna/store.dna`. |
| `HANDLED_TAG` | `'cynapse.handled'`, the reserved tag. |
| `REMOVED` | `'cynapse:removed'`, the text a retracted entry has in DNA. |
| `INSTALL_DNA` | The command that installs DNA. |
| `channelKey` | The key string of a subject. |
| `renderRef` | Renders a reference shorthand, such as `gh:spikyuni/cynapse#12`, as a link. |
| `CynapseError` | The error the CLI and the store raise on purpose, with `exitCode`, `code`, `details` and `help`. |
| `errorCodeFor` | The `code` string for any thrown value. |
| `exitCodeFor` | The exit code for any thrown value. |
| `helpFor` | The suggested next step for any thrown value. |
| `renderCliError` | What the CLI prints for an error, as text or `--json`. |
| `EXIT_OK` | Exit code `0`. |
| `EXIT_FAILURE` | Exit code `1`. |
| `EXIT_USAGE` | Exit code `2`. |
| `EXIT_TIMEOUT` | Exit code `3`. |
| `EXIT_AMBIGUOUS_ADDRESS` | Exit code `4`. |
| `EXIT_UNKNOWN_ADDRESS` | Exit code `5`. |
| `createProgram` | Builds the CLI's command tree, for driving the CLI in process. |
| `output` | Prints a value as text or JSON, by the current output format. |
| `printEmpty` | Prints an empty result that names what was empty. |
| `getOutputFormat` | The current output format. |
| `setOutputFormat` | Sets the output format. |
| `readPackageVersion` | The installed cynapse version. |
| `seed` | Builds the example world. The signature is covered; the world it builds is not. |

## `--json` output shapes

Every command prints the value below under `--json`. A type name means the type in
`src/store/types.ts` with every field it has. A listing is `{ count, items }`. An empty
listing is `{ count: 0, entity, items: [] }`, where `entity` names what was empty, such as
`"channels"`.

| Command | `--json` shape |
| --- | --- |
| `channel create` | `Channel` |
| `channel show` | `Briefing` |
| `channel list` | `{ count, items: Channel[] }` |
| `channel tree` | `ChannelTree[]` |
| `channel rename` | `Channel` |
| `channel resolve` | `Channel` |
| `channel add-key` | `Channel` |
| `channel owner` | `Channel` |
| `channel pin` | `Entry` |
| `channel view` | `View` |
| `channel delete` | `DeletedChannel` |
| `entry append` | `Entry` |
| `entry send` | `Entry` |
| `entry list` | `{ count, items: Entry[] }` |
| `entry show` | `Entry` plus `links: RenderedRef[]`, one per ref |
| `entry restore` | `Entry` |
| `entry edit` | `Entry` |
| `entry wait` | `Entry` (the reply) |
| `entry delete` | `Entry`; with `--erase`, `EraseResult` |
| `participant register` | `RegisteredParticipant` |
| `participant retire` | `Participant` |
| `participant rename` | `Participant` |
| `participant resolve` | `ResolvedAddress` |
| `participant list` | `{ count, items: Participant[] }` |
| `read` | `Member` |
| `unread` | `{ count, items: UnreadCount[] }` |
| `awaiting` | `{ count, items: Entry[] }` |
| `changes` | `{ token, count, items: ChannelChange[] }`; empty, `{ count: 0, entity, items: [], token }` |
| `tag` | `Entry` (the tagged entry, with its current tags) |
| `state list` | `{ count, items: StateRecord[] }` |
| `state set` | `StateRecord` |
| `state lifecycle` | `Channel` |
| `gui` | `{ url }` |

A failure under `--json`, including a usage error, prints
`{ "error": { "code", "message", "help", ...details } }` to stdout. `help` is the
suggested next step, such as the command to run, and is always present; in text mode it
is the `help:` line under the `error:` line. Its wording is prose, like `message`.
`ambiguous_address` adds `candidates`: `{ id, kind, name, registeredBy? }[]`. A `usage`
error for an unknown flag adds `options`, the flags that command accepts (`string[]`);
one for a missing or unknown subcommand adds `subcommands`, the group's subcommands
(`string[]`).

The `dev` commands (`dev seed`, `dev load-test`) are development tools, and their output is
not part of the contract.

## Reserved names

The store writes no entry of its own: an entry is something a participant wrote. A change
to a channel or a state record is read from the record itself, and `changes` names the
channels that changed (ADR-0015).

- **`cynapse.summary`**, an entry type a consumer writes. `entries(ref, { fromSummary: true })`
  and `entry list --from-summary` start at the latest one.
- **`cynapse.awaiting-reply`**, the state-record type for a wait that has to outlive the
  process ([Messaging](/cynapse/concepts/messaging/)). It is a convention, and the store
  does not enforce it.
- The state-record type `lifecycle` is reserved: `setState` refuses it, and only
  `setLifecycle` writes it. The lifecycle `deleted` is reserved too: only `deleteChannel`
  sets it.
- The text `cynapse:removed` is what a retracted entry holds in DNA. A program that reads
  the store with DNA's own tools sees it.

## Retracting, erasing and deleting

`retractEntry` (`entry delete`) hides an entry's text and ends the replies it awaits;
`restoreEntry` undoes it, and anyone may do either. `eraseEntry` (`entry delete --erase`)
removes the text, data, refs and tags for good, and reports what it could not reach in
`left`. A retracted or erased entry keeps its id, author, type, `parent` and `root`, and
carries `deleted`. `entries` hides it unless `includeDeleted` is set, and `search` never
returns it. `deleteChannel` sets the lifecycle `deleted`, which `listChannels` hides;
with `erase` it also erases every entry. No caller can be verified (ADR-0014).

## Reserved tags

| Tag | Rule |
| --- | --- |
| `cynapse.handled` | Defined on address channels only. Only the channel's owner may add or remove it, whether through `addTags`, `removeTags`, `cynapse tag` or at append time. Anyone else fails with `not_owner`, and on a work channel it fails with `not_address`. |

## Exit codes

| Code | Constant | Meaning |
| --- | --- | --- |
| `0` | `EXIT_OK` | Success, including `--help` and `--version`. |
| `1` | `EXIT_FAILURE` | The call was well formed but failed. Branch on the `code` string. |
| `2` | `EXIT_USAGE` | A usage error, such as an unknown flag, a bad value or a missing subcommand. Fix the call. |
| `3` | `EXIT_TIMEOUT` | `entry wait` ran out of time with no reply. Waiting again may still get one. |
| `4` | `EXIT_AMBIGUOUS_ADDRESS` | A name matched more than one live participant. |
| `5` | `EXIT_UNKNOWN_ADDRESS` | A name matched no live participant. |

## Error codes

The `code` string under `--json`, and `CynapseError.code` in the library.

| Code | Exit | When |
| --- | --- | --- |
| `usage` | `2` | Any usage error. |
| `failure` | `1` | A failure with no more specific code. |
| `not_found` | `1` | No channel, entry, participant or view matches the reference. |
| `id_conflict` | `1` | A key or handle already stands for something different, such as a registration key with a different kind. |
| `ambiguous_address` | `4` | A name matched more than one live participant; `details.candidates` lists them. |
| `unknown_address` | `5` | A name matched no live participant. |
| `timeout` | `3` | `entry wait` ran out of time. |
| `not_address` | `1` | `cynapse.handled` was used on a work channel. |
| `not_owner` | `1` | Someone other than the owner added or removed `cynapse.handled`. |
| `invalid_token` | `1` | A change token could not be read. |
| `foreign_token` | `1` | A change token came from another store; call `changes` without `--since` to start over. |
| `busy` | `1` | DNA did not answer. A write may or may not have landed; look before retrying. |
| `storage` | `1` | DNA refused the request or could not use the store file. `help` names the file. |
| `no_dna` | `1` | The `dna` program was not found. |
| `dna_too_old` | `1` | The `dna` program is older than cynapse needs. |
| `cynapse_too_old` | `1` | The `dna` program is newer than cynapse can talk to. |
| `handle_taken` | `1` | Another channel holds that handle. |
| `invalid_handle` | `1` | A channel handle has a character that is not allowed. |
| `subject_taken` | `1` | Another channel is already keyed by that subject. |
| `edit_conflict` | `1` | Someone else edited the entry first. |
| `invalid_input` | `1` | A value the store does not take. |
| `deleted` | `1` | The entry or channel is retracted, erased or deleted, so it cannot be changed. |
| `port_in_use` | `1` | `cynapse gui` could not bind its port. |
| `gui_not_installed` | `1` | `cynapse gui` needs `@spikyuni/cynapse-gui` installed. |

## `$DNA_STORE`

The CLI and `openStore()` use the user's DNA store, found as `dna` finds it: `$DNA_STORE`,
else `dna/store.dna` in `$XDG_DATA_HOME`, which defaults to `~/.local/share`. cynapse is the
instance named `cynapse` in it. `$CYNAPSE_HOME` is no longer read.

**A runtime that sets `$DNA_STORE` must pass it on to the agents it launches.** If it does not,
the agents write to a different store from the runtime's, and neither sees the other's
entries (ADR-0013, item 7). `--db <path>` overrides it for a single command.

`$CYNAPSE_PARTICIPANT` names the acting participant, by id or name, when `--as` is not given.

## What counts as breaking

From the first release, each of these is a breaking change:

- Removing or renaming a `Store` method, an export or a type, or changing a signature so
  that existing calls or implementations stop compiling.
- Removing or renaming a field in a returned type or a `--json` shape, changing its type,
  or making an optional field required in an input.
- Removing or changing the meaning of a reserved name.
- Changing who may add or remove a reserved tag, or what deleting an entry or a channel erases.
- Changing an exit code's value or meaning, or moving an existing failure to a different
  exit code or `code` string.
- Changing how the store path is resolved, or the name of the instance.
- Releasing a version that cannot open a store an earlier release wrote, from 0.2.0 on.

These are not breaking:

- Adding a `Store` method, an export, a type or a command.
- Adding an optional field to an input, or a field to a returned type or a `--json`
  shape. Readers must ignore fields they do not know.
- Adding a reserved name under `cynapse.`.
- Adding an error `code` for a failure that has none yet, on the exit code it already had.
- Changing human-readable text output and error messages. Branch on `--json` and on the
  `code`, never on prose.
