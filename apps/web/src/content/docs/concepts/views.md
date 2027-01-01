---
title: Views
description: "Saved filters over a channel's entries, and why a distilled ledger is a view rather than a copy."
---

A **view** is a named, saved filter over one channel's entries. A mission's raw ledger is
every entry. Its distilled ledger, the decisions and gate verdicts worth keeping, is a view
over the same channel. It isn't a second channel, so there is no second source of truth to
drift.

## Defining a view

```bash
cynapse channel view m-channel-ids distilled \
  --type sdd.decision --type sdd.gate --type sdd.leash
cynapse entry list m-channel-ids --view distilled
```

A filter combines:

| Option | Matches |
| --- | --- |
| `--type <type>` | Entries of this type, or `prefix.*` (repeatable; any of them) |
| `--exclude-type <type>` | Not this type or `prefix.*` |
| `--tag <tag>` | Entries carrying **any** of these tags |
| `--exclude-tag <tag>` | Not entries that carry this tag now, such as `cynapse.handled` |
| `--author <participant>` | Entries by any of these authors |
| `--exclude-author <participant>` | Not entries by this author |

Defining a view again under the same name replaces the filter. The channel's [briefing](/cynapse/concepts/channels/#the-briefing)
lists its views.

An excluded tag is checked against the entry's *current* tags, so removing the tag
brings the entry back.

`entry list --view <name>` combines the view's filter with any other options on the
command, so `--view distilled --after <entry> --meta-only` works.

## Limits

- A view filters one channel. Searching across channels is `Store.search`, in the library.
- Applying a view by default when a channel is `reconciled` is planned
  ([State and lifecycle](/cynapse/concepts/state-and-lifecycle/#cleanup-is-a-state-not-a-deletion)).

## Related

- CLI: [`channel view`](/cynapse/cli/channel/), [`entry list`](/cynapse/cli/entry/)
- API: [`View`, `ViewFilter`](/cynapse/api/types/)
