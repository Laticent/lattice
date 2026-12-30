# feybon

The unscoped npm name for **[@laticent/feybon](https://www.npmjs.com/package/@laticent/feybon)**,
the Feybon slide-deck engine by Laticent. It gives you the `feybon` command, so this works with
nothing installed:

```sh
npx feybon deck.md deck.pdf
```

This package holds no engine code. Its `feybon` command runs the CLI from `@laticent/feybon`, which
it depends on at exactly its own version: `feybon@1.2.3` runs `@laticent/feybon@1.2.3`. The two
always release together.

To import the engine in code, or for its CSS, palettes and other entry points, install the real
package:

```sh
npm install @laticent/feybon
```

- Docs: [feybon.com](https://feybon.com/)
- Source and issues: [github.com/Laticent/feybon](https://github.com/Laticent/feybon)
- License: AGPL-3.0-only, like the engine
  ([LICENSING.md](https://github.com/Laticent/feybon/blob/main/LICENSING.md)).
