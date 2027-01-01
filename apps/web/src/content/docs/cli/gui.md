---
title: gui
description: Open the Council's web viewer on a cynapse store.
---

## `cynapse gui`

Start the Council's web viewer on the store the CLI would use, serve it on a loopback port, print
the URL and open it in a browser. It runs until you press Ctrl-C (or the process receives `SIGTERM`),
then closes the server and the store.

The viewer is a separate package, `@spikyuni/cynapse-gui`, loaded only when you run this command. If it
is not installed next to cynapse the command fails with exit `1`:

```text
cynapse gui needs @spikyuni/cynapse-gui; install it next to cynapse: npm install -g @spikyuni/cynapse-gui
```

**Usage**

```bash
cynapse gui [--port <n>] [--no-open] [--as <participant>]
```

| Option | Effect |
| --- | --- |
| `--port <n>` | The loopback port to serve on. Default `4173`. A whole number. |
| `--no-open` | Print the URL without opening a browser. |
| `--as <participant>` | Who the viewer reads and writes as, by name or id. Default `council`. `$CYNAPSE_PARTICIPANT` is not used here. |

The server listens on `127.0.0.1` only. If the port is taken the command exits `1` with
`port 4173 is in use; pass --port <n> to pick another`. `--db` selects the store, as for every
command.

Triage's "Needs your input" lists the open needs-input records for that participant and the entries
that [await](/cynapse/cli/read/#cynapse-awaiting) their answer; answering replies to the entry, which ends the wait.

The viewer reads and writes as a registered participant. While nobody is registered under that name,
Triage says so and every write is refused; Hierarchy and Search still work. A `service` participant
registers a human, so registering `council` takes two commands (add the same `--db` if you use one):

```bash
cynapse participant register local:registrar --kind service --name local --self
cynapse --as local participant register local:council --kind human --name council
```

Under `--json` it prints the object `{ "url": "http://127.0.0.1:4173" }`, pretty-printed over three lines. Browser opening is best
effort (`open`, `cmd /c start` or `xdg-open`); on a machine with no opener you still get the URL.

**Examples**

```bash
cynapse gui
# cynapse gui on http://127.0.0.1:4173 (Ctrl-C to stop)
```

```bash
# Look at the example world on another port, without launching a browser
cynapse --db /tmp/demo.dna dev seed
cynapse --db /tmp/demo.dna gui --port 4999 --no-open
# cynapse gui on http://127.0.0.1:4999 (Ctrl-C to stop)
```

See [`dev seed`](/cynapse/cli/dev/#cynapse-dev-seed) for data to look at.
