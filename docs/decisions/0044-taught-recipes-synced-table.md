# 0044 — Taught commands and shortcuts are data in a synced table, run by the command registry

- **Status:** Accepted (decided 2026-12-29, [R47](../open-questions.md#resolved)); the table, recipe shapes and write actions built on Step 1 of [v0.11.0](../roadmap.md#v0110--teach-avchetan)
- **Date:** 2026-12-29
- **Builds on:** [command registry](../patterns/command-registry.md), [ADR-0032](0032-sync-tolerates-unknown-values.md), [ADR-0027](0027-corrections-from-synced-edits.md), [teach Avchetan](../product/teach-avchetan.md), non-negotiable rules 1, 2, 4, 6, 9 and 10

## Context
R37 decided that users can teach the app commands and capture shortcuts in plain words, made only of actions it already has. A model writes the first draft, and the result runs later on every device, without a model. So what is saved must be safe to run whoever wrote it, and readable by a device on another version.

## Decision
- **A new synced table `recipes`** in both dialects, migrations `sqlite/0017_recipes` and `pg/0024_recipes`, in the parity test:

  | Column | Notes |
  |---|---|
  | `id` | `derivedId('recipe', kind, name)` |
  | `kind` | `command` or `shortcut` |
  | `name` | Lowercase, one word |
  | `body` | JSON, checked by Zod: the steps of a command or the values of a shortcut |
  | `enabled` | True when made |
  | sync columns | `created_at`, `updated_at`, `updated_by_device`, `deleted_at` |

- **A body is data, never code.** Steps are a closed Zod union with typed arguments. The only template is one `{words}` blank, filled as plain text. A body holds at most 8 steps and 4,096 characters. It is checked when the model answers, when it is saved and **again each time it runs**, since it may have come through sync.
- **Steps run through what exists:** the command registry's handlers and the shared write actions, so every change goes through the repositories. Adding a task by hand has no shared write yet, so `task.add` is added.
- **Checked first, then run:** all steps are planned before the first write. A failure undoes the writes before it. The undo stack gets one entry for the whole command.
- **Shortcuts apply an extraction result.** Capture saves the entry and applies the shortcut's values in the same transaction, through the function that applies a model's answer, so derived IDs, tags and metric checks are the same. `extraction_model` is `shortcut:<recipe id>` and `status` is `processed`. The corrections code skips edits to those rows.
- **Category and project are stored by ID,** so a rename doesn't break a recipe. One that was merged is followed to its new row; one that is archived or deleted makes the shortcut stop, and the text is saved as a normal entry.
- **An unknown kind, step or field** (from a newer device) syncs on unchanged. The recipe is listed as needing an update and never runs in part.
- **Teaching** is one `generateStructured` call with its own prompt, `teach.v1`, built from the step list.

## Alternatives considered
- **Let the model write a script** in a sandbox. Far more could be taught, but it can't be checked by the person who saves it, and it would run on every device. Rejected in R37.
- **Ask the model at each run.** Slow, needs a model on the phone and offline, and could do something different each time. Rejected.
- **A list in `preferences`.** Two devices each changing it would lose one change, and it has a size limit. Rejected, as for goals (ADR-0042).
- **Expanding `gym` into a longer entry for the AI.** Simple, but needs a model, and the result can vary. Rejected.
- **One row per step.** More tables to sync, and a recipe could arrive half complete. Rejected.

## Consequences
- **Update order: the hub first,** as for every new table (R40). An older hub refuses it and recipes wait on the PC.
- A renamed recipe is a new row and the old one is deleted, in one transaction.
- New built-in actions become teachable only when a step is added for them, on purpose.
- Two devices editing the same recipe: the last change wins, whole (ADR-0034's notice doesn't cover it).
