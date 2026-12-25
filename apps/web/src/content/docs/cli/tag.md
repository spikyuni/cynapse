---
title: tag
description: Add or remove tags on an entry without rewriting it.
---

## `cynapse tag`

Add tags to an entry, remove tags from it, or both. Tags are namespaced strings such as
`truss.criteria-v2`. Adding a tag the entry already has, or removing one it does not, is harmless. DNA
records who changed the tags and when.

`cynapse.handled` is [reserved](/cynapse/concepts/types-tags-traits/#reserved-tags): only the
owner of an address channel may add or remove it. Anyone else fails with `not_owner`, and on a work
channel it fails with `not_address`, both with exit `1` and nothing changed. Adding it also ends the wait
the entry has on the owner.

A retracted or erased entry can't be tagged: the command fails with exit `1`.

With neither tags nor `--remove` it exits `2`. Additions are applied before removals. The result is the
target entry, so you see its tags after the change.

**Usage**

```bash
cynapse tag <entry> [tags...] [--remove <tag>]
```

| Option | Effect |
| --- | --- |
| `--remove <tag>` | Remove this tag. Repeatable. |

**Examples**

```bash
# Add one tag and drop another in a single call
cynapse --as sdd-conductor tag 729s7trf/145 demo.reviewed --remove demo.status
# 729s7trf/145 tags: demo.reviewed
```

```bash
# Several tags at once
cynapse --as sdd-conductor tag 729s7trf/145 sdd.decided sdd.v2
```

Tags are what [`entry list --tag`](/cynapse/cli/entry/#cynapse-entry-list) and
[`channel view --tag`](/cynapse/cli/channel/#cynapse-channel-view) filter on. See
[Types, tags and traits](/cynapse/concepts/types-tags-traits/).
