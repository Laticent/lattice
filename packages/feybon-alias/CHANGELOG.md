# feybon

## 1.0.0-rc.2

### Patch Changes

- `npx feybon deck.md deck.pdf` now works: the unscoped `feybon` package runs the Feybon CLI at the same version as `@laticent/feybon`.

  `feybon` and `faybon` (a typo guard that says "did you mean feybon?" first) forward the arguments, input, output and exit code to `@laticent/feybon`'s own CLI, and release in lockstep with it.
- Updated dependencies:
  - @laticent/feybon@1.0.0-rc.2
