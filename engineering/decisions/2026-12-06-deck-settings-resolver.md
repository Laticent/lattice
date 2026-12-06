---
status: proposed
summary: One resolve function per deck setting, inside the kernel the render path already calls, gathered by resolveDeckSettings; a spec L1 field deck.settings; a case file generated from the settings registry; the spec-case gate counts spec cases only again.
---

# One resolver for every deck setting (spec-clean-1-0, S3)


## 1. The problem

The spec's shared cases can see three deck values (`deck.drawing`, `deck.finish`, `deck.logo`), read off
rendered classes. PR #3830 moved every lint finding out of `spec/conformance/lfm/`, so 31 settings with a
value list now have no shared case. A second implementation cannot check what it resolves `card-tag:` or
`pace:` to.

## 2. What the render path does today (measured)

A probe, 2026-12-06, rendered every valued `spec: '4.2'` row (37 keys, plugin registers included),
every listed value, as written and in upper case.

- Every key folds case: the upper-case value stamps the same classes. 0 differences.
- Every unknown word renders exactly as an absent key.
- Each key resolves through its own kernel in `lib/core/resolve-<key>.js`: a reader (`frontMatterName`,
  `topLevelRegisterValue` or an axis register's `read`, which fold in `preset:`) and a class function
  (`drawingClasses`, `venueClass`, `makeRegister().classes` …). The render paths call those, and nothing
  returns the resolved *value*: it exists only as a class token, or as no token at all for a default.

## 3. Design

**One per-key `resolve`, inside the kernel the render path already calls.** Each `resolve-<key>.js` gets a
`resolve<Key>(raw) → value`, and its class function becomes a map over it (`drawingClasses(v) =
DRAWING_REGISTER[resolveDrawing(v)]`). Axis registers get it once, in `makeRegister` (`resolve`, built on
the same `parse` that `classes` uses). The render call sites do not change. A new
`lib/core/resolve-deck-settings.js` maps each key to its render reader and its `resolve`, and exports
`resolveDeckSettings(frontMatter) → { key: value }`. A unit test fails when a valued `spec: '4.2'` row has no
entry, so a new setting cannot skip it.

**The value.** A one-word register resolves to its word, lower case. A register with axes resolves to an
object with one entry per axis (`{ "edge": "left", "weight": "regular" }`), so a reader compares an axis
without parsing a string. A preset's value counts, as it does on the render path. An unknown word
resolves as if the key were absent: to the registry's default.

**The default, machine-readable.** The registry publishes each default only in a `$comment`. The schema
build adds JSON Schema's standard `default` where the row's default is made of listed words. Where it
depends on another setting (`color-mode:` on the theme, `venue:` on the size, `align:` and `card-tag:` on
the component, `backdrop:` on the finish), the value is `null`: the deck did not choose, and the other
setting decides.

**The spec.** One L1 field, `deck.settings`, in `spec/conformance/lfm/README.md`, and one sentence in
§10. Contract words only.

**The cases.** `tools/build-settings-cases.js`, run by `npm run build`, writes
`spec/conformance/lfm/settings-resolve.json` from the registry alone: per setting, each listed value
resolves to itself, its upper-case spelling resolves to the same value, and an unknown word resolves to the
default. `build:check` fails when it is stale. The expectations come from the registry, never from the
resolver, so the case can fail.

**The gate.** `deck-setting.spec-case` counts `spec/conformance/lfm/` only again (#3830's stopgap out).

## 4. Rejected

- **A generic resolver from the registry's value lists, pinned to the render path by a parity test.** No
  kernel edits, but it is a second implementation of every key, which HARD RULE #1 forbids; the parity test
  would only find the drift after it happened.
- **Read the value off the rendered classes in the adapter.** Defaults stamp no class, and `pace:`,
  `delivery:`, `split:` and `preset:` stamp none at all.
