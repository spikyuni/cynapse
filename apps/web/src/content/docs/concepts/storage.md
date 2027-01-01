---
title: Storage
description: "Where the store lives, what DNA does for it, the errors it can raise, backups, and what comes after one machine."
---

The store is kept in [DNA](https://github.com/cyberuni/dna), so cynapse needs the `dna`
program, 0.2.0 or later, on the `PATH`, or named in `$DNA_PROGRAM`. There is nothing else to set up: the
first command creates the store, and DNA starts and stops its own service for it
([ADR-0015](https://github.com/spikyuni/cynapse/blob/main/docs/adr/0015-rebuild-on-dna.md)).
What this gives you, and where it stops, is on
[Guarantees and limits](/cynapse/concepts/guarantees/).

## Where the store lives

```text
~/.local/share/dna/store.dna        # your DNA store; $DNA_STORE names another
```

`--db <path>` overrides it for one command, and `openStore({ path })` in the library. The
directory is created when the store is opened.

**`$DNA_STORE` decides which store a group of processes shares.** A runtime that sets it
has to pass the same value on to the agents it launches, or they write to different stores.

It is the store you use for everything in DNA. cynapse is one
[view](https://cyberuni.github.io/dna/concepts/views/) in it, named `cynapse`. What cynapse
records is in that view, whoever wrote it, and cynapse asks only about what is in it. Its
messages can still be connected to your other datums, and `--view cynapse` shows them in DNA's own
commands. It lives outside any repository on purpose. Agents reach it through the CLI's narrow reads (`--unread`, `--meta-only`,
`--from-summary`, `--view`), never by searching files. Only distilled results, such as an
ADR or a channel's summary, belong in a repository.

## Errors from DNA

| Code | When | What to do |
| --- | --- | --- |
| `no_dna` | The `dna` program was not found. | Install it: `curl -fsSL https://cyberuni.github.io/dna/install.sh \| sh` |
| `dna_too_old` | `dna` is older than cynapse needs. | `dna update` |
| `cynapse_too_old` | `dna` is newer than cynapse can talk to. | Upgrade cynapse. |
| `busy` | DNA did not answer. A write may or may not have landed. | Look, then retry. |
| `storage` | DNA refused the request or could not use the file. | Read the message; `dna store check` says whether the store is whole. |

## Back up and move

Use DNA's own tools, such as `dna store copy`. While a service has the store open it is
several files, so copying only `store.dna` can miss the latest writes. A copy holds
everything in the store, not only cynapse's messages.
cynapse has no backup or export command of its own.

A store written by cynapse 0.1 (`cynapse.db`) is not read and not changed.

## Growth

Nothing is removed on its own. Entries stay, retracted and erased entries keep their place,
and the `retention` trait is recorded but not acted on. The store grows with every write.

## Starting over

To rebuild an example store, run `cynapse --db <path> dev seed --reset`, which deletes the
store first. It refuses your own store, so it never deletes that one
([`dev`](/cynapse/cli/dev/)).

## Beyond one machine (planned)

A store belongs to one machine. Sharing between machines waits for DNA's design for it.

## Related

- [Guarantees and limits](/cynapse/concepts/guarantees/)
- CLI: [global options](/cynapse/cli/) (`--db`), [`dev load-test`](/cynapse/cli/dev/)
- API: [`openStore`](/cynapse/api/store/#opening-a-store)
