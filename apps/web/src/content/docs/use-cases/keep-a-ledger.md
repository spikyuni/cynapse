---
title: Keep a ledger and hand it over
description: "A mission records every step in order; a saved view distils the decisions and gates, a summary entry gives a starting point, and a successor reads only what it needs."
---

An SDD mission writes down every step it takes: drafts, gate verdicts, decisions. When it
ends, the raw log has done its job, but the decisions must survive, and whoever picks up
related work later should read them without wading through everything.

## Stories

- **As a conductor,** I want every step of a mission recorded in order, so that I can show
  how the result came about.
- **As a judge,** I want my verdict recorded as structured data, so that tools can read it
  without parsing prose.
- **As a successor,** I want to read the decisions and the latest summary, not the raw
  log, so that I take over without reading everything.
- **As the team,** I want a finished mission's distilled record kept without a second copy,
  so that there is one source of truth.

## Use case

| | |
| --- | --- |
| Actors | A conductor agent; judge agents; a successor session or agent |
| Goal | A complete, ordered record of the mission, and a short way into it |
| Preconditions | None beyond a channel for the mission |
| Result | A reconciled channel with a `distilled` view and a summary entry |

**Main flow**

1. The conductor opens the mission's channel.
2. The conductor and the judges append each step as a typed entry: `sdd.step`, `sdd.gate`
   with its verdict in `data`, `sdd.decision`.
3. The conductor saves a `distilled` view: the decisions and the gate verdicts.
4. When the mission ends, the conductor appends a `cynapse.summary` entry and moves the
   channel to `reconciled`.
5. A successor reads the distilled view, or starts at the summary.
6. To check something in detail, the successor lists headers only, then shows the entries
   it needs.

**Alternatives**

- **5a. The successor needs one exact step.** It fetches the entry by its short reference,
  such as `1rvj8gwv/113`.
- **4a. The mission resumes after reconciling.** Moving it back to `active` reopens it; the
  summary stays as a checkpoint.

The raw entries are never removed by reconciling. A view is a filter over the same entries,
so the distilled record can't drift from the raw one.

## Scenario: a successor reads a finished mission

**Given** the conductor, the judges and the successor are registered
([Participants](/cynapse/concepts/participants/#registration)):

```bash
cynapse participant register demo:hub --kind service --name demo --self
for name in conductor spec-judge impl-judge successor; do
  cynapse --as demo participant register "demo:$name" --kind agent --name "$name"
done
```

**And** a mission whose steps, gates and decision were recorded:

```console
$ cynapse --as conductor channel create m-channel-ids --type sdd.mission \
    --title "Channel identity and renameable handles" --member conductor:conductor
created m-channel-ids  sdd.mission  active  0 entries  Channel identity and renameable handles

$ cynapse --as conductor entry append m-channel-ids --type sdd.step --body "Drafted the spec."
appended 1rvj8gwv/88 to m-channel-ids

$ cynapse --as spec-judge entry append m-channel-ids --type sdd.gate --data '{"gate":"spec","verdict":"pass"}'
appended 1rvj8gwv/104 to m-channel-ids

$ cynapse --as conductor entry append m-channel-ids --type sdd.decision \
    --body "Handles stay as aliases after a rename."
appended 1rvj8gwv/113 to m-channel-ids

$ cynapse --as conductor entry append m-channel-ids --type sdd.step --body "Implemented rename and aliases."
appended 1rvj8gwv/117 to m-channel-ids

$ cynapse --as impl-judge entry append m-channel-ids --type sdd.gate --data '{"gate":"impl","verdict":"pass"}'
appended 1rvj8gwv/129 to m-channel-ids
```

**When** the conductor distils it, summarises it and reconciles it:

```console
$ cynapse --as conductor channel view m-channel-ids distilled --type sdd.decision --type sdd.gate
view distilled saved on m-channel-ids

$ cynapse --as conductor entry append m-channel-ids --type cynapse.summary \
    --body "Done: handles rename and old handles resolve. Both gates passed."
appended 1rvj8gwv/140 to m-channel-ids

$ cynapse --as conductor state lifecycle m-channel-ids reconciled
m-channel-ids is now reconciled
```

**Then** a successor reads the distilled record, or starts at the summary:

```console
$ cynapse --as successor entry list m-channel-ids --view distilled
1rvj8gwv/104  m-channel-ids  2026-12-24T11:16:02.916944Z  spec-judge  sdd.gate  {"gate":"spec","verdict":"pass"}
1rvj8gwv/113  m-channel-ids  2026-12-24T11:16:04.570715Z  conductor  sdd.decision  Handles stay as aliases after a rename.
1rvj8gwv/129  m-channel-ids  2026-12-24T11:16:07.029867Z  impl-judge  sdd.gate  {"gate":"impl","verdict":"pass"}

$ cynapse --as successor entry list m-channel-ids --from-summary
1rvj8gwv/140  m-channel-ids  2026-12-24T11:16:09.416312Z  conductor  cynapse.summary  Done: handles rename and old handles resolve. Both gates passed.
```

`--from-summary` starts at the summary and includes everything recorded after it.

**And** it can scan every step's header before reading any in full:

```console
$ cynapse --as successor entry list m-channel-ids --meta-only
1rvj8gwv/88  m-channel-ids  2026-12-24T11:16:01.608492Z  conductor  sdd.step
1rvj8gwv/104  m-channel-ids  2026-12-24T11:16:02.916944Z  spec-judge  sdd.gate
1rvj8gwv/113  m-channel-ids  2026-12-24T11:16:04.570715Z  conductor  sdd.decision
1rvj8gwv/117  m-channel-ids  2026-12-24T11:16:05.817149Z  conductor  sdd.step
1rvj8gwv/129  m-channel-ids  2026-12-24T11:16:07.029867Z  impl-judge  sdd.gate
1rvj8gwv/140  m-channel-ids  2026-12-24T11:16:09.416312Z  conductor  cynapse.summary
```

## Related

- [Views](/cynapse/concepts/views/): saved filters.
- [State and lifecycle](/cynapse/concepts/state-and-lifecycle/#cleanup-is-a-state-not-a-deletion):
  reconciling is a state, not a deletion.
