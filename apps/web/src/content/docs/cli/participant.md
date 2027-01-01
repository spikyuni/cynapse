---
title: participant
description: Register, retire, rename and resolve participants, and list them for reconciliation.
---

A [participant](/cynapse/concepts/participants/) registered by a unit has an id minted by DNA, a
registration key, a status (`active` or `retired`), and an **address channel** keyed by its id and owned
by it ([ADR-0013](https://github.com/spikyuni/cynapse/blob/main/docs/adr/0013-messaging-between-participants.md)).

`<participant>` arguments, and `--as`, take a participant's id or the exact name of one active participant.
Registration is the only way a participant comes to exist.

## `cynapse participant register`

Register a participant under a key namespaced by the registering unit, such as
`cyberlegion:role/reviewer`. It creates the participant and its address channel (handle made from
`--name`, with the end of the id appended if that handle is taken), with the participant as its owner and
a member with role `owner`. Direct messages to the participant therefore show in its
`cynapse unread`.

- Registering an active key again is a no-op.
- Registering a retired key revives it, in the same address channel, keeping its name. Rename it
  separately.
- The same key with a different `--kind` fails with `id_conflict`.

The registering unit is a participant of kind `service`. It registers itself with `--self`, and then
registers its participants acting as itself (`--as <its id or name>`); a registrant that isn't a `service`
fails.

**Usage**

```bash
cynapse participant register <key> --kind <kind> --name <name> [--self]
```

| Option | Effect |
| --- | --- |
| `--kind <kind>` | Required. `agent`, `human` or `service`. Anything else exits `2`. |
| `--name <name>` | Required. The name it resolves by. Not unique. |
| `--self` | A unit registering itself, which must be a `service`. Without it, the registrant is `--as`. |

**Examples**

```bash
cynapse participant register demo:runtime --kind service --name runtime --self
# registered 5z7ttkek/67  service  runtime  active  registered by 5z7ttkek/67  address runtime
cynapse --as 5z7ttkek/67 participant register demo:role/reviewer --kind agent --name reviewer
# registered 5z7ttkek/88  agent  reviewer  active  registered by 5z7ttkek/67  address reviewer
```

## `cynapse participant retire`

Mark a participant `retired`. It stops resolving; its address channel stays readable, and it is never
deleted, because entries name it as their author. Retiring a retired participant is a no-op. A retired
participant is named by its id, since its name no longer resolves.

```bash
cynapse --as <unit> participant retire <participant>
```

## `cynapse participant rename`

Rename a participant and its address channel's handle. The old handle stays as an alias, so it still resolves.

```bash
cynapse --as <unit> participant rename <participant> <name>
```

## `cynapse participant resolve`

The one active participant whose id, name, or address channel's handle or alias is exactly `<name>`,
with its address channel. The match is exact: no prefixes, no case folding. It never picks among
several matches.

| Outcome | Code | Exit |
| --- | --- | --- |
| One match | | `0` |
| More than one | `ambiguous_address` | `4` |
| None | `unknown_address` | `5` |

An ambiguous name lists every candidate, in the text message and as `error.candidates` under `--json`.
Address one by its id instead.

```json
{
  "error": {
    "code": "ambiguous_address",
    "message": "\"reviewer\" names 2 active participants; address one by its id: …",
    "help": "pass one of the candidates by id, or a more specific name",
    "candidates": [
      { "id": "jkn7j90t/88", "kind": "agent", "name": "reviewer", "registeredBy": "jkn7j90t/67" },
      { "id": "jkn7j90t/153", "kind": "human", "name": "reviewer", "registeredBy": "jkn7j90t/67" }
    ]
  }
}
```

**Usage**

```bash
cynapse participant resolve <name> [--kind <kind>]
```

| Option | Effect |
| --- | --- |
| `--kind <kind>` | Only this kind. Repeatable. |

## `cynapse participant list`

List participants, ordered by id. Each text line is `id  kind  name  status  [registered by unit]`. A
runtime starting after a crash lists what it registered and retires what it no longer runs. An empty
result prints `0 participants found`.

| Option | Effect |
| --- | --- |
| `--status <status>` | `active` or `retired`. Anything else exits `2`. |
| `--registered-by <participant>` | Only participants this unit registered. |
