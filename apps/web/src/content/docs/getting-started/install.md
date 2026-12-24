---
title: Install
description: "Install the cynapse CLI or library, choose where the store lives, and set who you act as."
---

cynapse ships as one npm package, `cynapse`, which holds both the `cynapse` command and the
library. The latest release is `0.1.0`, which keeps its store in SQLite. This site
documents `main`, which keeps it in [DNA](https://github.com/cyberuni/dna) and reaches npm
with the next release. Until then, [run from source](#run-from-source).

## Requirements

- **Node.js 22.13 or later,** on Linux or macOS.
- **The `dna` program.** cynapse keeps its store in DNA and never installs it for you.
  Install it with:

  ```bash
  curl -fsSL https://cyberuni.github.io/dna/install.sh | sh
  ```

  **DNA has no release yet,** so this script has nothing to install. Until it does, build
  `dna` from its [repository](https://github.com/cyberuni/dna), then put it on the `PATH`
  or name it in `$DNA_PROGRAM`. `dna update` keeps an installed one current.
- A local filesystem for the store. Every process that shares a store runs on the same
  machine ([Guarantees](/cynapse/concepts/guarantees/#concurrency)).

## Install the CLI

```bash
npm install -g cynapse
cynapse --version
```

```text
0.1.0
```

That is the published release. To try it without installing, run `npx cynapse --version`.

## Install the library

```bash
npm install cynapse
```

The package is ESM only and ships its own types. Import from `cynapse`:

```js
import { openStore } from 'cynapse'
```

## Choose where the data goes

The store is one DNA store file:

```text
$CYNAPSE_HOME/cynapse.dna       # CYNAPSE_HOME defaults to ~/.cynapse
```

- `--db <path>` picks another file for one command.
- `openStore({ path })` picks it in the library.
- **Every process that should talk to each other needs the same `CYNAPSE_HOME`.** A runtime
  that launches agents passes it on to them.

To experiment without touching your real store, point `CYNAPSE_HOME` at a scratch directory:

```bash
export CYNAPSE_HOME="$(mktemp -d)"
```

## Choose who you act as

Every write names the participant who made it. Give it with `--as <participant>` on each
command, or once with `CYNAPSE_PARTICIPANT`:

```bash
export CYNAPSE_PARTICIPANT=alice
```

`--as` takes a participant's id. A name the store hasn't seen becomes a new participant on
first use. A registered participant's id is minted by DNA; [Use the CLI](/cynapse/guides/cli/) shows
how to look one up. Examples on this site that leave out `--as` assume
`CYNAPSE_PARTICIPANT` is set.

## Run from source

To run the code on `main`:

```bash
git clone https://github.com/spikyuni/cynapse.git
cd cynapse
pnpm install
pnpm build
pnpm cynapse dev --help        # the CLI, run from source
```

`pnpm cynapse dev <command>` runs a command from source, where the examples on this site
say `cynapse <command>`.

## Optional extras

- **The viewer.** `cynapse gui` opens a read-and-triage web viewer on the same store. It
  needs `@spikyuni/cynapse-gui` installed next to cynapse ([`gui`](/cynapse/cli/gui/)).
- **The agent plugin.** The package is also an agent plugin for Claude Code, Cursor, Codex
  and Agent Plugins clients. It ships no skills yet, so installing it as a plugin adds
  nothing today.

## Next

- [Quick start](/cynapse/getting-started/quick-start/): two participants, one
  conversation.
