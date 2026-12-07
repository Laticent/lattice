#!/bin/bash
set -euo pipefail

# SessionStart hook — makes a fresh Claude Code on the web container able to
# run the full quality pipeline (lint, unit + integration tests, build, and
# PDF rasterization for visual review). Fresh containers clone the repo with
# NONE of the following, so every one of those commands fails until set up:
#
#   1. node_modules        → biome (lint), node --test, the build toolchain
#   2. poppler-utils        → pdfinfo / pdftoppm: PDF page counts (integration
#                            tests) AND rasterize-for-review.sh / pixel-check
#   3. CHROME_PATH         → marp-cli's headless Chromium (integration tests,
#                            any deck render). puppeteer caches the binary but
#                            it isn't on PATH.
#
# Web-only: local checkouts already have all three and we don't want to mutate
# a developer's machine on session start.
if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "$CLAUDE_PROJECT_DIR"

# Every line this hook prints to stdout lands in the session's INITIAL CONTEXT and is
# paid for on the spot. Measured on a real session before this wrapper existed: the
# setup chatter below — npm's banner, the 28-artifact build log, apt's package lists —
# came to 3,763 o200k_base tokens, none of which a reader acts on when setup SUCCEEDS.
# So every step runs through `quiet`: its output goes to a log, and the log is printed
# ONLY when the step fails, which is the one case where the detail is the whole point.
# The log path is named in the failure message so a human can go read the rest.
#
# Not a silencer: a failing step is LOUDER than before, because its output is no longer
# buried in a hundred lines of successful noise.
QUIET_LOG="${TMPDIR:-/tmp}/lattice-session-start.$$.log"
# Harden the path before anything writes to it. A TMPDIR pointing at a missing directory
# makes the redirect fail, which under `set -e` would kill the hook at a step that never
# ran; and the file is truncated because a reused PID would otherwise append to a previous
# session's log and get tailed with it.
mkdir -p "$(dirname "$QUIET_LOG")" 2>/dev/null || QUIET_LOG="/tmp/lattice-session-start.$$.log"
: >"$QUIET_LOG" 2>/dev/null || QUIET_LOG=/dev/null

# Run a step quietly, and on failure print THAT STEP'S OWN output — not the tail of the
# shared log, which would hand a reader 39 lines of the previous successful step framed as
# this one's error. The line count before the call is the delta's left edge.
quiet() {
  local before after delta
  before=$(wc -l <"$QUIET_LOG" 2>/dev/null || echo 0)
  if "$@" >>"$QUIET_LOG" 2>&1; then return 0; fi
  after=$(wc -l <"$QUIET_LOG" 2>/dev/null || echo 0)
  delta=$(( after - before ))
  echo "  (session-start: '$*' failed — its own output follows; full log at $QUIET_LOG)"
  if [ "$delta" -gt 0 ]; then
    tail -n "$delta" "$QUIET_LOG" | tail -40
  else
    echo "  (the step produced no output)"
  fi
  return 1
}

# Same capture, but SILENT on failure — for a step that has a fallback arm after it. A
# non-root container fails every bare `apt-get` and succeeds on `sudo`; reporting the first
# arm would print four false alarms into the session's opening context, which is the exact
# cost this wrapper exists to remove.
quiet_try() {
  "$@" >>"$QUIET_LOG" 2>&1
}

# 1. JS deps. npm install (not ci) is idempotent and benefits from
#    container-state caching after the first run; the lockfile pins versions.
#    Its `prepare` step also runs `lefthook install`, wiring the git hooks so
#    the pre-commit / pre-push gates are actually active in this session.
#    If it fails, nothing after it can work: CLAUDE.md says we develop Lattice from this
#    repo's own build and never from anything else, so the session must stop and tell the
#    owner first. `cant_build` prints that in plain words below the step's own output, and
#    the hook ends with exit 0: a SessionStart hook's stdout reaches the session's context
#    only on exit 0 (the comment above QUIET_LOG relies on the same rule), and on exit 1 the
#    session would start without ever seeing why. The banner is also copied to stderr, which
#    a human sees only in verbose mode; the session saying it is what reaches the owner.
cant_build() {
  local banner="LATTICE CANNOT BE BUILT IN THIS SESSION: $1 failed (its output is above).
CLAUDE.md: we develop Lattice here and never consume it. Say this to the owner FIRST,
before any other work, and report no measurement, test or render until a build succeeds."
  # Ask the registry the way npm itself connects (its proxy and registry config), bounded.
  # npm reports an unreachable registry several ways, so its install output is no test, and
  # a DNS lookup is wrong both ways (a proxy-only host fails it while npm works; an egress
  # block passes it while npm fails). "Likely": a failed ping does not prove it is why.
  if ! timeout 10 npm ping >/dev/null 2>&1; then
    banner="$banner
Likely cause: this environment cannot reach the npm registry (package installs are off).
Fix: the owner turns package installs on in the environment's network settings, then
starts a new session; a running session may not pick the change up."
  fi
  printf '\n%s\n' "$banner"
  printf '\n%s\n' "$banner" >&2
}
# --no-save: an npm that writes lockfiles differently (10.9.9 drops the `libc` fields) would
# otherwise rewrite package-lock.json in every session, leaving the tree dirty and the Stop hook
# asking to commit it (owner, 2026-12-07). It still installs from the lockfile and runs `prepare`.
if ! quiet npm install --no-save --no-audit --no-fund; then
  cant_build "'npm install'"
  exit 0
fi

# 1b. The generated bundles. dist/ and the docs-site bundles are BUILT, not
#     committed (.gitignore, 2026-08-17), so a fresh container has neither. Almost
#     everything here needs them: `node dist/lattice.js`, the unit and
#     integration suites, the docs site, and the agent-facing catalog
#     dist/docs/components.pick.md that CLAUDE.md tells you to grep. ~16s, no
#     browser. Idempotent — a no-op when they are already current.
# A build failure must NOT abort the hook under `set -euo pipefail`, because everything
# below it — poppler-utils and CHROME_PATH — is what the render pipeline needs. But a
# session with a stale or missing dist/ must not be told it is ready either (CLAUDE.md:
# report nothing until a build succeeds), so it gets the same banner as a failed install
# and the closing "ready" line is withheld. The build self-bootstraps a cold tree, so this
# is a no-op on a warm one.
BUILD_OK=1
quiet npm run build || { BUILD_OK=0; cant_build "'npm run build'"; }

# 2. System deps for the PDF pipeline. A fresh container's apt index is often
#    stale, so refresh it once before installing — a stale index 404s on the
#    pinned .deb and silently leaves pdfinfo missing, which fails the integration
#    gate (and, under set -e, aborts the rest of this hook before CHROME_PATH is
#    exported). Only pay the update cost when something actually needs installing.
if ! command -v pdfinfo >/dev/null 2>&1 || ! command -v mogrify >/dev/null 2>&1 \
   || ! fc-list 2>/dev/null | grep -qi "noto color emoji"; then
  quiet_try apt-get update || quiet sudo apt-get update || true
fi

# 2a. poppler-utils → pdfinfo / pdftoppm (PDF page counts + rasterize-for-review).
#     Non-fatal: a transient apt outage must not abort the rest of setup; the
#     pre-push gate re-checks pdfinfo loudly anyway.
if ! command -v pdfinfo >/dev/null 2>&1; then
  quiet_try apt-get install -y poppler-utils || quiet sudo apt-get install -y poppler-utils || true
fi

# 2b. ImageMagick → mogrify / identify, used by tools/rasterize-for-review.sh
#     for --crop / --region detail shots. Best-effort and non-fatal: the script
#     degrades to a poppler-only path (plain + --overview render, with PNG sizes
#     read via python3) when ImageMagick is absent, so a transient apt outage
#     only costs the crop feature, not visual review.
if ! command -v mogrify >/dev/null 2>&1; then
  quiet_try apt-get install -y imagemagick || quiet sudo apt-get install -y imagemagick || true
fi

# 2c. Color emoji font. The owned render paths (lattice-engine, lattice)
#     emit raw unicode emoji as plain text (no twemoji <img>), so a color emoji
#     font must be present for them to render in color in headless Chromium. The
#     webfont @import in lattice.css is a portable bonus, but an installed font
#     is the reliable guarantee. Idempotent: skip if already present.
if ! fc-list 2>/dev/null | grep -qi "noto color emoji"; then
  quiet_try apt-get install -y fonts-noto-color-emoji || quiet sudo apt-get install -y fonts-noto-color-emoji || true
fi

# 3. Point marp-cli at the puppeteer-cached Chromium for the whole session
#    (and thus for the pre-push integration gate, which inherits this env).
CHROME_BIN="$(ls /root/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome 2>/dev/null | sort -V | tail -1 || true)"
if [ -n "$CHROME_BIN" ] && [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  echo "export CHROME_PATH=\"$CHROME_BIN\"" >> "$CLAUDE_ENV_FILE"
fi

# 4. Docs-site deps. docs/ is a SEPARATE npm package (not a root workspace), so
#    the root install above never touches it — yet any docs/src/** preview or
#    screenshot needs it. Install best-effort so docs work is never blocked on a
#    manual `cd docs && npm install` (the single most-rediscovered friction).
#    Non-fatal and quiet.
#
#    DELIBERATELY UNGATED. This used to be wrapped in a test for the astro BIN
#    existing, to spare a warm container the heavy Astro/CodeMirror install. That
#    gate could tell an EMPTY tree from an installed one, but not a STALE tree
#    from a current one — and a stale docs/node_modules is exactly what a warm
#    container carries. The bin exists in every astro version, so the gate
#    short-circuited on precisely the tree that needed repairing, silently, and
#    the next `npm run build` died at config load blaming one package's missing
#    export (see engineering/gotchas/docs-site.md, "Docs build dies at config
#    load"). Measured cost of dropping it: ~2.4s when the tree is already current,
#    ~4s when it is stale — in which case it heals the drift (astro 6.3.7 ->
#    7.2.10, verified). That is what the gate was buying, against a silent dead end.
#
#    --no-save IS LOAD-BEARING, not tidiness. A plain `npm install` REWRITES
#    docs/package-lock.json even when the tree is already current, so an
#    unconditional install would hand every session a dirty lockfile before the
#    first prompt — noise in `git status`, and a real chance of being swept into an
#    unrelated commit. The rewrite is two-sided and the second half is the worse
#    one: it adds `dev: true` to ~20 optional platform packages AND DELETES the
#    four `libc` arrays on lightningcss-linux-*-{gnu,musl}. `libc` is what npm
#    reads to pick a musl vs glibc binary, and the committed lock carries it
#    because Dependabot writes with a newer npm than the node 22 pinned here.
#    --no-save still reconciles node_modules against package.json, so it heals the
#    drift; it just does not write the lockfile back. Verified: lockfile
#    byte-identical across repeated runs, stale tree still healed.
#
#    KNOWN, ACCEPTED: docs/package.json's postinstall is
#    `patch-package --error-on-fail`, and the `>/dev/null 2>&1 || true` here
#    swallows it. Reify has already finished by then, so a patch that stops
#    matching (a sonner bump vs docs/patches/sonner+2.0.7.patch) leaves an
#    INSTALLED BUT UNPATCHED tree with no signal — and this step now runs every
#    session rather than once. Applies cleanly today (sonner@2.0.7); if the docs
#    site starts misbehaving around sonner/toasts, run `cd docs && npx
#    patch-package --error-on-fail` by hand to see what this hook is hiding.
#
#    BOUNDED at 180s because ungating created a new stall. When npm genuinely needs
#    the network and cannot reach it, it burns its fetch-retry backoff before giving
#    up: measured 73s against a refusing registry, with a 300s ceiling from npm's own
#    fetch-timeout (--no-save makes no difference — 72.9s vs 73.9s). The old bin gate
#    skipped the install entirely on a warm container, so that wait is a cost this
#    change introduced, not one it inherited. 180s is ~5x the 36s cold install and
#    ~75x the 2.4s warm one. Killing npm mid-flight is safe: it stages before it
#    reifies, so a timeout leaves node_modules EMPTY rather than half-written, and
#    the next install repairs it (measured: killed at 8s -> 0 entries -> clean 22s
#    install -> astro 7.2.10).
( cd "$CLAUDE_PROJECT_DIR/docs" && timeout 180 npm install --no-save --no-audit --no-fund ) >/dev/null 2>&1 || true

# 5. Point every session at the centralized standard-practice digest. The hook's
#    stdout lands in the session's initial context, so this one line is what
#    turns "rediscover the sandbox each time" into "read it once, up front".
if [ "$BUILD_OK" = 1 ]; then
  echo "Lattice sandbox ready — standard practice (render / docs-site / lint / test cheatsheet): see CLAUDE.md § \"Cloud sandbox\"."
fi
exit 0
