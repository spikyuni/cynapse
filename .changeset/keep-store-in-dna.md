---
'cynapse': minor
'@spikyuni/cynapse-gui': minor
---

**Breaking.** cynapse keeps its store in [DNA](https://github.com/cyberuni/dna) instead of SQLite
(ADR-0015). It needs the `dna` program, 0.2.0 or later. cynapse is a view in your own DNA store, which
`$DNA_STORE` names, else `~/.local/share/dna/store.dna`. `$CYNAPSE_HOME` is no longer read, and an
old `cynapse.db` is neither read nor changed.

- Every `Store` method is async. `SqliteStore`, `resolveDbPath`, the id helpers and
  `cynapse/sqlite-warning` are gone; use `openStore` and `resolveStorePath`.
- Ids are DNA's. `seq` and `handle#seq` are gone, and `--after` and `--to` take an entry.
- Renamed: a channel's `state` is `lifecycle`, `parent` is `anchor` and `context` is `refs`; a
  state record's `kind` is `type` and `subject` is `participant`; a `live` participant is `active`.
- `dev seed` needs `--db`, and refuses your own DNA store.
- The store no longer writes `cynapse.*` log entries.
- `entry delete` retracts, and `entry restore` undoes it; `--erase` removes for good.
  `channel delete` hides the channel, and erases only with `--erase`.
- `entry append --id` is `--key`. New: `entry edit` and `editEntry`.
- An address channel's owner is a member of it, so it shows in the owner's `unread`.
- A full disk or a damaged store fails with `storage`, and an unanswered request with `busy`.
- A type prefix filter such as `sdd.*` is literal and case-sensitive.
- `createChannel` takes `members` and `refs`, written with the channel.
- A wait ends when the person awaited answers or handles the message. New: `--awaits`,
  `--mention`, and `cynapse awaiting`.
- Naming a participant no longer creates one. The library takes ids and refuses an unknown one
  with `not_found`; the CLI also takes the one active participant of a name, and fails with
  `ambiguous_address` or `unknown_address` otherwise. Register first with `participant register`.
  `addParticipant` and the `NewParticipant` type are gone, and so are unregistered participants.
- The viewer reads and writes as the registered participant named `council`, or the one
  `cynapse gui --as <participant>` names. When nobody is registered under that name, Triage says so
  and shows the commands that register them.
- In the viewer, "Needs your input" also lists the entries that await the reader, and answering one
  replies to it, which ends the wait.
- Text output shows a participant's name instead of the id, with the id where two active
  participants share the name. `--json` keeps ids.
