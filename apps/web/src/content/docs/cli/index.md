---
title: CLI
description: The cynapse command, with its global options, environment, references, exit codes and a table of every command.
---

The binary is `cynapse`. Every command opens the local store, does one thing through the
[`Store`](/cynapse/api/store/) interface, and closes it again. Any number of processes can read and write
the same store at once: [DNA](https://github.com/cyberuni/dna)'s service, which starts and stops by
itself, takes their writes in turn. Commands need the [`dna` program](/cynapse/getting-started/install/#requirements).

The CLI follows the
[10 agent-CLI principles](https://github.com/kunchenguid/axi#the-10-principles): structured output on
demand, a definitive empty state, and exit codes a caller can branch on. See
[Agent-friendly output](/cynapse/concepts/agent-friendly-output/) for the reasoning.

**Usage**

```bash
cynapse [global options] <command> [subcommand] [args] [options]
```

## Global options

Global options go before the command name or anywhere after it.

| Option | Effect |
| --- | --- |
| `--json` | Emit JSON instead of human-readable text. Applies to every command's success output. The JSON is pretty-printed with a 2-space indent. |
| `--db <path>` | The DNA store file. Defaults to your own DNA store. |
| `--as <participant>` | The participant acting. Defaults to `$CYNAPSE_PARTICIPANT`. |
| `-v, --version` | Print the version and exit `0`. |
| `-h, --help` | Print usage and exit `0`. Works on every command. |

## Environment

| Variable | Effect |
| --- | --- |
| `DNA_STORE` | The DNA store file, for `dna` and cynapse alike. Defaults to `dna/store.dna` in `$XDG_DATA_HOME`, which is `~/.local/share` unless you changed it. `--db` overrides it. |
| `CYNAPSE_PARTICIPANT` | The participant to act as when `--as` is not given. |
| `DNA_PROGRAM` | The `dna` program to use. Defaults to `dna` on the `PATH`. |

Commands that write need an identity, and so do `read`, `unread`, `awaiting`, `entry list --unread` and `entry wait`.
The one exception is `participant register --self`. With neither `--as` nor `$CYNAPSE_PARTICIPANT`, these commands fail with exit `2`:

```text
no participant: pass --as <participant> or set CYNAPSE_PARTICIPANT
```

Read-only commands (`channel list`, `channel tree`, `entry show`, `state list`, …) do not need one.
`channel show` accepts one and, when given, adds the participant's unread count to the briefing.

`<participant>`, here and in every command and option, is a registered participant's id or the exact name
of one active participant. Naming one never creates it: a name nobody has fails with `unknown_address`
(exit `5`), and a shared one with `ambiguous_address` (exit `4`). See
[Participants](/cynapse/concepts/participants/).

## Channel and entry references

Wherever a command takes `<channel>`, it accepts any of:

| Form | Example |
| --- | --- |
| The channel's id | `729s7trf/83` |
| Its current handle | `m-channel-ids` |
| A handle it used to have | `demo-notes` after `channel rename demo-notes notes-2` |

Wherever a command takes `<entry>`, it takes the entry's id, such as `729s7trf/145`. DNA mints ids. See
[Channels](/cynapse/concepts/channels/) and [Entries](/cynapse/concepts/entries/).

`--ref` values are different: they are free-form [reference shorthands](/cynapse/api/refs/)
such as `gh:spikyuni/cynapse#12`, stored as written.

## Output

Success output goes to stdout: text by default, or pretty-printed JSON (2-space indent) with `--json`.
A listing that matches nothing says so, such as `0 channels found` or `0 unread entries found`, rather
than printing a blank line. Under `--json` an empty listing is `{ "count": 0, "entity": "channels", "items": [] }`.
A non-empty listing under `--json` is `{ "count": n, "items": [...] }`.

Errors go to stdout too, with no stack trace: `error: <message>` and a `help: <next step>` line in
text, and a JSON object carrying a stable code and the same `help` under `--json`. stderr is left for diagnostics. See [Errors](#errors).

## Errors

Under `--json`, a failure (a usage error included) prints `{ "error": { "code", "message", "help" } }`
on stdout, so a caller branches on the reason without parsing prose. `help` is the suggested next step,
the same text as the `help:` line in text mode:

```console
$ cynapse --json entry show nope
{
  "error": {
    "code": "not_found",
    "message": "no entry found for \"nope\"",
    "help": "check the reference: `cynapse channel list`, `cynapse entry list <channel>` and `cynapse participant list` show what exists"
  }
}
```

A usage error names what the command accepts. An unknown flag adds `options`, the flags the command
takes; a command group run without a subcommand, or with an unknown one, adds `subcommands`:

```console
$ cynapse channel
error: missing subcommand
help: run `cynapse channel <subcommand>` with one of create, show, list, tree, delete, rename, resolve, add-key, owner, pin, view; `cynapse channel <subcommand> --help` shows its flags
```

The `code` is the contract; the `message` and `help` are for people and agents to read and may change. These codes are stable:

| Code | Exit | Meaning |
| --- | --- | --- |
| `usage` | `2` | Any usage error listed under [Exit codes](#exit-codes). Fix the call. |
| `not_found` | `1` | The channel, entry, view, participant or subject key named doesn't exist. Fix the reference. |
| `id_conflict` | `1` | A key or handle already stands for something different. Don't retry; investigate. |
| `handle_taken` | `1` | Another channel holds that handle. |
| `invalid_handle` | `1` | A channel handle has a character that is not allowed. |
| `subject_taken` | `1` | Another channel is already keyed by that subject. |
| `invalid_input` | `1` | A value the store does not take. |
| `deleted` | `1` | The entry is retracted or erased, so it can't be changed. |
| `edit_conflict` | `1` | Someone else edited the entry first. Read it and edit again. |
| `not_owner` | `1` | Only the address channel's owner may add or remove `cynapse.handled`. Ask the owner. |
| `not_address` | `1` | `cynapse.handled` was given on a work channel; it is defined on address channels only. |
| `no_dna` | `1` | The `dna` program was not found. `help` names the install command. |
| `dna_too_old` | `1` | `dna` is older than cynapse needs. Run `dna update`. |
| `cynapse_too_old` | `1` | `dna` is newer than cynapse can talk to. Upgrade cynapse. |
| `busy` | `1` | DNA did not answer. A write may or may not have landed; look before retrying. |
| `storage` | `1` | DNA refused the request or could not use the store file. |
| `port_in_use` | `1` | `cynapse gui` can't bind its port. Pass `--port`. |
| `gui_not_installed` | `1` | `cynapse gui` can't find `@spikyuni/cynapse-gui`. |
| `invalid_token` | `1` | `changes --since` got something that isn't a change token. Call `changes` without `--since`. |
| `foreign_token` | `1` | The change token came from another store. Call `changes` without `--since`. |
| `timeout` | `3` | `entry wait` saw no reply within `--timeout`. Wait again, or give up. |
| `ambiguous_address` | `4` | The name matches more than one active participant. `error.candidates` lists each one's `id`, `kind`, `name` and `registeredBy`; address one by its id. |
| `unknown_address` | `5` | The name matches no active participant. Check the name, or register it. |
| `failure` | `1` | Any failure not yet given its own code. Read it only as "failed". |

A failure that gets its own code later moves out of `failure`; a code above never changes meaning.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success, including `--help` and `--version`. |
| `1` | The command ran and failed; `error.code` above says why. A failed load test also exits `1`. |
| `2` | Usage error: unknown flag or subcommand, a command group run without a subcommand (the error lists its subcommands), missing `--as`, an option value that does not parse (`--data`, `--value`, `--limit`, `--port`, …), `--membership`, `--kind` or `--status` outside its set, `--store` without `--native-id` (or the reverse), `--kind address` without `--owner`, `tag` with nothing to do, `dev seed --reset` without `--db`. |
| `3` | Timed out: `entry wait` saw no reply within `--timeout` (`timeout`). |
| `4` | Ambiguous address: a participant name matched more than one active participant (`ambiguous_address`). |
| `5` | Unknown address: a participant name matched no active participant (`unknown_address`). |

The same constants are exported as `EXIT_OK`, `EXIT_FAILURE`, `EXIT_USAGE`, `EXIT_TIMEOUT`,
`EXIT_AMBIGUOUS_ADDRESS` and `EXIT_UNKNOWN_ADDRESS`. See
[Errors](/cynapse/api/#errors).

## Commands

| Command | What it does |
| --- | --- |
| [`channel create`](/cynapse/cli/channel/#cynapse-channel-create) | Create a channel; idempotent for `--store`/`--native-id`, `--anchor` and `--key`. |
| [`channel show`](/cynapse/cli/channel/#cynapse-channel-show) | The briefing: purpose, members, refs, open state, pinned entries, views, children. |
| [`channel list`](/cynapse/cli/channel/#cynapse-channel-list) | List channels, filtered by kind, type, anchor or lifecycle state. Deleted channels are hidden unless `--include-deleted`. |
| [`channel tree`](/cynapse/cli/channel/#cynapse-channel-tree) | Channels with the child channels anchored in them. |
| [`channel delete`](/cynapse/cli/channel/#cynapse-channel-delete) | Hide a channel; with `--erase`, also erase its entries. |
| [`channel rename`](/cynapse/cli/channel/#cynapse-channel-rename) | Rename a channel; the old handle stays as an alias. |
| [`channel resolve`](/cynapse/cli/channel/#cynapse-channel-resolve) | Find the channel keyed by a subject's store and native id. |
| [`channel add-key`](/cynapse/cli/channel/#cynapse-channel-add-key) | Add an alias key to a channel, such as a subject's new native id. |
| [`channel owner`](/cynapse/cli/channel/#cynapse-channel-owner) | Change an address channel's owner. |
| [`channel pin`](/cynapse/cli/channel/#cynapse-channel-pin) | Pin an entry in its channel. |
| [`channel view`](/cynapse/cli/channel/#cynapse-channel-view) | Save a filter as a named view. |
| [`entry append`](/cynapse/cli/entry/#cynapse-entry-append) | Append an entry; re-appending the same `--key` is a no-op. |
| [`entry send`](/cynapse/cli/entry/#cynapse-entry-send) | Append to a participant's address channel, resolved by name. |
| [`entry list`](/cynapse/cli/entry/#cynapse-entry-list) | List a channel's entries in the order recorded, with filters. Retracted and erased ones are hidden unless `--include-deleted`. |
| [`entry show`](/cynapse/cli/entry/#cynapse-entry-show) | Show one entry, with its refs rendered as links. |
| [`entry delete`](/cynapse/cli/entry/#cynapse-entry-delete) | Retract an entry's words; with `--erase`, remove them for good. |
| [`entry restore`](/cynapse/cli/entry/#cynapse-entry-restore) | Undo a retraction. |
| [`entry edit`](/cynapse/cli/entry/#cynapse-entry-edit) | Change an entry's body. |
| [`entry wait`](/cynapse/cli/entry/#cynapse-entry-wait) | Wait for the first reply in an entry's thread from someone else. |
| [`participant register`](/cynapse/cli/participant/#cynapse-participant-register) | Register a participant and its address channel; idempotent by key. |
| [`participant retire`](/cynapse/cli/participant/#cynapse-participant-retire) | Retire a participant; it stops resolving. |
| [`participant rename`](/cynapse/cli/participant/#cynapse-participant-rename) | Rename a participant; the old handle stays as an alias. |
| [`participant resolve`](/cynapse/cli/participant/#cynapse-participant-resolve) | Resolve a name to exactly one active participant. |
| [`participant list`](/cynapse/cli/participant/#cynapse-participant-list) | List participants by status and registering unit. |
| [`read`](/cynapse/cli/read/#cynapse-read) | Advance your read cursor on a channel, by default to its latest entry. |
| [`changes`](/cynapse/cli/read/#cynapse-changes) | Channels that changed since a token; the cheap poll. |
| [`unread`](/cynapse/cli/read/#cynapse-unread) | Channels you are a member of with unread entries, plus what you follow elsewhere. |
| [`awaiting`](/cynapse/cli/read/#cynapse-awaiting) | Entries that wait for your answer. |
| [`tag`](/cynapse/cli/tag/) | Add or remove tags on an entry. |
| [`state list`](/cynapse/cli/state/#cynapse-state-list) | List state records. |
| [`state set`](/cynapse/cli/state/#cynapse-state-set) | Set a state record. |
| [`state lifecycle`](/cynapse/cli/state/#cynapse-state-lifecycle) | Move a channel to a lifecycle state. |
| [`gui`](/cynapse/cli/gui/) | Open the Council's web viewer on this database. |
| [`dev seed`](/cynapse/cli/dev/#cynapse-dev-seed) | Build an example world in a store. |
| [`dev load-test`](/cynapse/cli/dev/#cynapse-dev-load-test) | Concurrent writers append to one channel; check order and integrity. |

:::note
Syncing between machines is designed but not built;
there are no commands for them yet.
:::
