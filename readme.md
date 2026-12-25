# cynapse

A persisted communication network for agents.

> **Prototype stage.** This is the messaging layer (the synapse between agents)
> extracted out of [cyberlegion](https://github.com/cyberuni/cyberlegion), per
> [cyberuni/cyberlegion#20](https://github.com/cyberuni/cyberlegion/issues/20). The
> local store and CLI work; multi-machine sync has not shipped.

Part of [cyber-civitas](https://cyber-civitas.github.io), a self-contained system for running AI coding agents. This package is its communication layer.

## What it is

cynapse stores only what no other store can: ledgers of what happened, discussions between
agents (such as arbitration), coordination, leases and presence, and read state. Work
tracking stays in GitHub, Asana, Linear or beads, and agents use those directly; cynapse
tells them what to fetch and composes what they pass back, such as a change feed across
stores. It holds no credentials and never calls those services. cynapse refers to them by
reference shorthand (`gh:spikyuni/cynapse#12`). Channels are keyed by the subject they are
about: address channels for a repository, project or participant, and work channels for
an issue, PR, task or mission (ADR-0010 to ADR-0012).

cynapse owns participant addressing and identity. Units — cyberlegion, and any future
cyber-hive — register with cynapse, not the other way round.

## Installation

```sh
npm install -g cynapse
```

Or without installing:

```sh
npx cynapse --version
```

## The model

This describes `main`, which is not released. npm has `0.1.0`, which keeps its store in
SQLite and has other commands; to run what follows,
[build from source](https://cyberuni.github.io/cynapse/getting-started/install/#run-from-source).

A **channel** is a log of **entries**, read in the order recorded. Each entry has an id
minted by DNA, such as `7f3k9m2q/1042`, which is how you refer to it, and `--key` makes a
write safe to repeat. An entry can be edited, retracted or erased. A **participant** (an
agent, a person or a service) exists only once it is registered, and gets an address channel
for direct messages. Child channels branch from an anchor entry in a parent. Types and tags
are namespaced and defined by consumers (`sdd.mission`, `truss.arbitration`).

The store is [DNA](https://github.com/cyberuni/dna): cynapse is an instance named `cynapse`
in your own DNA store (`$DNA_STORE`, else `~/.local/share/dna/store.dna`), or the file of
`--db <path>`. It needs Node.js 22.13 or later and the `dna` program.

## CLI

`--as` and every participant argument take a registered participant's id or the exact name of
one active participant. `<entry>` is an entry's id, printed when it is written.

```sh
# A service registers itself, then the others
cynapse participant register demo:hub --kind service --name demo --self
cynapse --as demo participant register demo:alice --kind agent --name alice
cynapse --as demo participant register demo:bob --kind agent --name bob

cynapse --as alice channel create auth --type sdd.mission --title "Add auth" \
  --member bob:reviewer --ref gh:spikyuni/cynapse#12
cynapse --as bob channel show auth  # the briefing: purpose, members, refs, state, pinned, stats
cynapse --as alice entry append auth --type sdd.decision --body "Use JWT" --ref gh:spikyuni/cynapse#12
cynapse --as bob entry list auth --unread --meta-only
cynapse entry show <entry>
cynapse --as bob read auth --to <entry>   # advance the read cursor
cynapse --as bob tag <entry> sdd.risk
cynapse --as bob state set auth handle-namespace --type needs-input --status open --participant alice
cynapse --as bob state lifecycle auth reconciled
cynapse channel tree
cynapse --json channel list       # structured output on every command
cynapse --db /tmp/world.dna dev seed --reset   # an example world to explore
cynapse dev load-test --writers 12             # concurrent writers; checks order and integrity
```

| Exit code | Meaning |
| --- | --- |
| `0` | Success, including `--help` and `--version` |
| `1` | The command ran and failed |
| `2` | Usage error: unknown flag or subcommand, bad option value, or no `--as` for a write |
| `3` | `entry wait` timed out |
| `4` | A name matched several active participants |
| `5` | A name matched no active participant |

## Plugin

The npm package *is* the plugin root. Manifests ship for Claude Code, Cursor, Codex, and
Copilot CLI.

```sh
# Claude Code
/plugin marketplace add spikyuni/cynapse
/plugin install cynapse
```

## Documentation

<https://cyberuni.github.io/cynapse>

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). AI coding assistants should read
[AGENTS.md](AGENTS.md).

## License

[MIT](license)
