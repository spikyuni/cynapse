---
'cynapse': minor
'@spikyuni/cynapse-gui': minor
---

**Breaking.** cynapse keeps its store in [DNA](https://github.com/cyberuni/dna) instead of SQLite
(ADR-0015). It needs the `dna` program. The store is `$CYNAPSE_HOME/cynapse.dna`; an old
`cynapse.db` is neither read nor changed.

- Every `Store` method is async. `SqliteStore`, `resolveDbPath`, the id helpers and
  `cynapse/sqlite-warning` are gone; use `openStore` and `resolveStorePath`.
- Ids are DNA's. `seq` and `handle#seq` are gone, and `--after` and `--to` take an entry.
- Renamed: a channel's `state` is `lifecycle`, `parent` is `anchor` and `context` is `refs`; a
  state record's `kind` is `type` and `subject` is `participant`; a `live` participant is `active`.
- The store no longer writes `cynapse.*` log entries.
- `entry delete` retracts, and `entry restore` undoes it; `--erase` removes for good.
  `channel delete` hides the channel, and erases only with `--erase`.
- `entry append --id` is `--key`.
- A wait ends when the person awaited answers or handles the message. New: `--awaits`,
  `--mention`, and `cynapse awaiting`.
