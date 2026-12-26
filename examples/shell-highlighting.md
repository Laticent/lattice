---
marp: true
palette: indaco
meta: Shell highlighting · Owned grammar
---

<!-- @meta{layout=title, class=no-finish} -->

# Shell blocks that read as code

`Syntax highlighting`

A command list is the shape a shell block actually takes on a slide. Stock highlight.js gives it one token in six lines. Feybon ships its own grammar rather than borrowing a wrong one.

---

<!-- @meta{layout=code} -->

`The everyday case · Command list`

## The commands a deck actually shows now carry color.

`bash · package managers, container and cloud CLIs, flags`

```bash
npm install @laticent/feybon
npx @laticent/feybon build deck.md --theme indaco
docker compose up -d --build
kubectl apply -f k8s/ --namespace prod
curl -sSL https://get.example.sh | sh
tar -czf dist.tgz dist/ && rm -rf .git
```

---

<!-- @meta{layout=compare-code} -->

`Same source · Two grammars`

## Painting more is not the same as painting correctly.

`powershell on bash · lively and wrong`

```powershell
OUT_DIR=${OUT_DIR:-dist}
git tag -m "release 1.4.0"
cp my-file.txt "$OUT_DIR"
```

`Feybon shell · lively and right`

```bash
OUT_DIR=${OUT_DIR:-dist}
git tag -m "release 1.4.0"
cp my-file.txt "$OUT_DIR"
```

---

<!-- @meta{layout=content} -->

## What the borrowed grammar gets wrong is invisible at a glance

- A default value read as a flag
  - In `${OUT_DIR:-dist}`, `-dist` is the fallback value, not an option.
- Strings that stop being strings
  - A quoted commit message renders as bare words; `v1.4.0` becomes the number `1.4`.
- It fails in the direction that survives review
  - The slide looks more alive, not less. Nobody catches it in the room.

---

<!-- @meta{layout=code} -->

`Scripts too · Nothing lost`

## A real script keeps everything stock bash got right, and gains the rest.

```bash
#!/usr/bin/env bash
set -euo pipefail

for f in "$OUT_DIR"/*.css; do
  if [[ ! -s "$f" ]]; then
    echo "empty: $f" >&2
    exit 1
  fi
done
```

_Trimmed for the slide; the real script also checks the lockfile._

---

<!-- @meta{layout=compare-code} -->

`Tag the shape · Two grammars`

## `sh` is a script; `console` is a transcript. The lint knows.

`sh · the script grammar`

```sh
kubectl apply -f k8s/
helm upgrade api ./chart
```

`console · the prompt is a prompt`

```console
$ npm run build
built 19 slides
```

---

<!-- @meta{layout=content} -->

## Two tags, two grammars, one message

- `sh`, `bash`, `zsh` parse a script
  - Control flow, substitution and quoting — with commands and flags on top.
- `shell`, `console` mark a transcript
  - Their job is the `$` prompt, so a script tagged that way colors almost nothing.
- The linter catches the mix-up
  - It names both tags and the fix, so nobody guesses why a block looks flat.

---

<!-- @meta{layout=code} -->

`Universal blocks · One per slide`

## A code slide takes a below-note now.

```bash
kubectl rollout status deploy/api --timeout=90s
kubectl logs -l app=api --since=10m | grep -i error
```

— Note: `--timeout` is the rollout budget, not the request budget.
