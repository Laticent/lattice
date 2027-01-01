#!/usr/bin/env bash
# Scan every agent skill we ship or load with NVIDIA SkillSpector and report findings the baseline does not excuse.
#
# SkillSpector (github.com/NVIDIA/SkillSpector, Apache-2.0) reads an agent skill BEFORE an agent
# loads it and flags prompt injection, data exfiltration, privilege escalation, unpinned
# installs, MCP tool poisoning and similar. It never runs the skill. This script runs it
# STATIC-ONLY (--no-llm): nothing leaves the machine and no key is needed.
#
# What it scans (one target per skill or folder):
#   .claude/skills/*/                the skills our own agent sessions load
#   <kit>/plugin/skills/*/           the agent kit's Claude Code plugin skill
#   <kit>/repo/skills/*/             the agent kit's drop-in repo skill
#   <kit>/skills/                    the agent kit's per-task skill files
#   <kit>/repo/{CLAUDE.md,AGENTS.md,feybon.mdc}, <kit>/plugin/.claude-plugin/*.json
#                                    files an agent loads on its own, one target each
#   <kit>/start.md, <kit>/{start,paste,render,authoring,examples}/   instructions people paste into an agent
#   <kit>/layouts.md, <kit>/{layouts,plugins,reference,upload}/   the catalog an agent reads to pick a layout
#   <kit>/review/                    the bundled deck checker an agent runs
# With <kit>/README.md, that is every file in the agent kit an agent reads or runs. The list is checked against the
# kit both ways: a target that is gone, or a kit file no target covers, makes the scan incomplete (exit 2).
# test/unit/tools/agent-kit-structure.test.js runs that check on the built kit (`--list`), so a folder renamed in the kit
# fails its own PR instead of a night.
# <kit> is the agent-kit root: `dist/agent-kit` locally (run `npm run build` first), or the
# `ai/` folder of a Laticent/kits checkout, which is the copy users actually download.
#
# Usage:
#   tools/scan-skills.sh [KIT_DIR] [--md FILE] [--sarif-dir DIR]
#   npm run scan:skills                      # local, against dist/agent-kit
#   tools/scan-skills.sh [KIT_DIR] --list    # check the target list against the kit and print it; no scanner needed
#
# Findings that .github/skillspector-baseline.yaml matches are suppressed; every OTHER finding,
# at any severity, counts (--fail-on-findings). Prints `targets=N`, `skills=N`, `findings=N`
# on stdout for the nightly to read.
# Exit: 0 clean · 1 at least one unexcused finding · 2 the scan could not run, or did not cover everything (a target gave
# no readable report or SARIF, or the target list and the kit differ).
# An incomplete scan still scans and reports what it can, but writes no SARIF: code scanning closes every alert an
# upload leaves out, so a partial one would mark findings fixed that nobody fixed.
#
# Needs `skillspector` on PATH (Python 3.12+). Pin the version the baseline was reviewed on:
#   pipx install "git+https://github.com/NVIDIA/skillspector.git@<sha>"   (sha: SKILLSPECTOR_REF
#   in .github/workflows/skillspector-nightly.yml)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KIT="$ROOT/dist/agent-kit"
MD=""
SARIF_DIR=""
LIST=0
while [ $# -gt 0 ]; do
  case "$1" in
    --md) MD="$2"; shift 2 ;;
    --sarif-dir) SARIF_DIR="$2"; shift 2 ;;
    --list) LIST=1; shift ;;
    -h|--help) sed -n '2,/^set -uo/p' "$0" | grep '^#'; exit 0 ;;
    *) KIT="$1"; shift ;;
  esac
done
BASELINE="$ROOT/.github/skillspector-baseline.yaml"

if [ "$LIST" -eq 0 ] && ! command -v skillspector >/dev/null 2>&1; then
  echo "scan-skills: skillspector is not on PATH — see this file's header to install it" >&2
  exit 2
fi
if [ ! -d "$KIT/skills" ]; then
  echo "scan-skills: no agent kit at $KIT (run \`npm run build\`, or pass the ai/ folder of a Laticent/kits checkout)" >&2
  exit 2
fi
KIT="$(cd "$KIT" && pwd)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# One scan per skill. SkillSpector refuses --baseline on a --recursive scan, so every folder
# holding a SKILL.md is its own target. The kit's per-task files (<kit>/skills/*.md) carry no
# SKILL.md and scan as one target.
TARGETS=()
for group in "claude:$ROOT/.claude/skills" "kit-plugin:$KIT/plugin/skills" "kit-repo:$KIT/repo/skills"; do
  label="${group%%:*}"
  base="${group#*:}"
  for skill in "$base"/*/SKILL.md; do
    [ -f "$skill" ] || continue
    d="$(dirname "$skill")"
    TARGETS+=("$label/$(basename "$d")|$d")
  done
done
TARGETS+=("kit-skills|$KIT/skills")
for f in repo/CLAUDE.md repo/AGENTS.md repo/feybon.mdc plugin/.claude-plugin/plugin.json \
         plugin/.claude-plugin/marketplace.json start.md start paste render authoring examples \
         layouts.md layouts plugins reference upload review README.md plugin/README.md; do
  TARGETS+=("kit/$f|$KIT/$f")
done

# Kit files nobody hands to an agent as instructions: the license texts.
NOT_SCANNED=(LICENSE LICENSE-EXCEPTIONS NOTICE.md THIRD-PARTY-LICENSES.txt)

# COVERAGE, BOTH WAYS. A scan that covered less than the kit must not read as a clean night. Each skill group holds at
# least one skill, every named target exists, and every kit file sits under a target or in NOT_SCANNED. A gap makes the
# scan incomplete (exit 2) and is named in the report; the targets that do exist are still scanned. Before this, one
# renamed folder (`components` became `layouts`) stopped the scan on ten nights, 2026-12-23 to 2027-01-01, and the report did not say why.
GAPS=()
for group in "$ROOT/.claude/skills" "$KIT/plugin/skills" "$KIT/repo/skills"; do
  compgen -G "$group/*/SKILL.md" >/dev/null || GAPS+=("no SKILL.md under ${group#"$ROOT"/}")
done
for d in "$ROOT"/.claude/skills/*/; do
  [ -f "$d/SKILL.md" ] || GAPS+=(".claude/skills/$(basename "$d") has no SKILL.md, so no target covers it")
done
compgen -G "$KIT/skills/*.md" >/dev/null || GAPS+=("the kit's skills/ holds no .md")
PRESENT=()
for t in "${TARGETS[@]}"; do
  p="${t#*|}"
  if [ -e "$p" ]; then PRESENT+=("$t"); else GAPS+=("the target ${p#"$KIT"/} is not in the kit"); fi
done
TARGETS=("${PRESENT[@]}")
while IFS= read -r gap; do
  [ -n "$gap" ] && GAPS+=("$gap")
done < <(
  cd "$KIT" && find . ! -type d | sed 's|^\./||' | sort | while IFS= read -r file; do
    for skip in "${NOT_SCANNED[@]}"; do [ "$file" = "$skip" ] && continue 2; done
    for t in "${TARGETS[@]}"; do
      p="${t#*|}"
      case "$KIT/$file" in "$p" | "$p"/*) continue 2 ;; esac
    done
    # One line per new folder, not one per file in it: the highest folder on the path that holds no target at all.
    top="${file%%/*}"
    while [ "$top" != "$file" ] && [[ "${TARGETS[*]}" == *"|$KIT/$top/"* ]]; do
      rest="${file#"$top"/}"; top="$top/${rest%%/*}"
    done
    echo "no target covers $top in the kit"
  done | uniq
)
for gap in "${GAPS[@]+"${GAPS[@]}"}"; do echo "scan-skills: INCOMPLETE, $gap" >&2; done
if [ "$LIST" -eq 1 ]; then
  for t in "${TARGETS[@]}"; do echo "${t%%|*}"; done
  [ "${#GAPS[@]}" -eq 0 ] || exit 2
  exit 0
fi
printf '%s\n' "${GAPS[@]+"${GAPS[@]}"}" >"$WORK/gaps"

# Record the targets in order first: the summary and the SARIF merge read these lists, so the
# report's order does not depend on which scan finishes first.
: >"$WORK/names"
# The jobs run in reverse: the slowest target by far, review/, is near the end, and started last it runs on alone.
JOBLIST=()
for t in "${TARGETS[@]}"; do
  IFS='|' read -r name dir <<<"$t"
  slug="${name//\//__}"
  echo "$name|$slug" >>"$WORK/names"
  JOBLIST=("$slug|$dir" "${JOBLIST[@]+"${JOBLIST[@]}"}")
  if [ -n "$SARIF_DIR" ]; then
    # Where a reader finds the scanned files: repo-relative for our own skills, and under a
    # `Laticent/kits/ai/` prefix for the kit, which lives in that repository and not in this tree.
    # Test the KIT arm first: in CI the kit is checked out INSIDE the repo workspace.
    case "$dir" in
      "$KIT"/*) where="Laticent/kits/ai/${dir#"$KIT"/}" ;;
      "$ROOT"/*) where="${dir#"$ROOT"/}" ;;
      *) where="$dir" ;;
    esac
    [ -f "$dir" ] && where="$(dirname "$where")"
    echo "$slug|$where" >>"$WORK/sarif-targets"
  fi
done

# PARALLEL. The targets are independent, and one after another they took 29 min on a GitHub
# runner (each scans twice: the verdict, then SARIF), against a job limit where a timeout ends
# the night in silence. One scan per core. SCAN_JOBS overrides the count.
scan_one() {
  local slug="${1%%|*}" dir="${1#*|}" rc
  skillspector scan "$dir" --no-llm --fail-on-findings --baseline "$BASELINE" \
    -f json -o "$WORK/$slug.json" >"$WORK/$slug.log" 2>&1
  rc=$?
  echo "$rc" >"$WORK/$slug.rc"
  if [ -n "$SARIF_DIR" ]; then
    skillspector scan "$dir" --no-llm --baseline "$BASELINE" \
      -f sarif -o "$WORK/$slug.sarif" >>"$WORK/$slug.log" 2>&1
    echo "$?" >"$WORK/$slug.sarif-rc"
  fi
}
export -f scan_one
export BASELINE WORK SARIF_DIR
# The scanner gives each group of rules 300 s per file. check.mjs comes near that on a busy machine, and one group that
# ran out almost certainly dropped 18 results on 2027-01-01. A file that still runs out makes the scan incomplete, below.
export SKILLSPECTOR_MAX_STATIC_ANALYSIS_SECONDS_PER_ARTIFACT="${SKILLSPECTOR_MAX_STATIC_ANALYSIS_SECONDS_PER_ARTIFACT:-900}"
JOBS="${SCAN_JOBS:-$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 2)}"
printf '%s\0' "${JOBLIST[@]}" >"$WORK/jobs"
xargs -0 -n 1 -P "$JOBS" bash -c 'scan_one "$1"' _ <"$WORK/jobs"

# A HOLE is a target whose result cannot be trusted: the scanner failed (exit 2 or more, which still writes a file), or
# its report or SARIF is missing, unreadable or empty, or the scanner stopped early on a file and still exits 0, which is
# what it does when a file reaches the time limit. Exit 1 is a finding, or a high risk score, and is a full result.
# A hole makes the scan incomplete, like a gap. Without the SARIF half, one failed upload file closed that target's alerts.
node - "$WORK" "${SARIF_DIR:+sarif}" >>"$WORK/gaps" <<'EOF' || echo "the results could not be read" >>"$WORK/gaps"
const fs = require('node:fs');
const path = require('node:path');
const [dir, wantSarif] = process.argv.slice(2);
const read = (file) => { try { return fs.readFileSync(path.join(dir, file), 'utf8'); } catch { return ''; } };
const json = (file) => { try { return JSON.parse(read(file)); } catch { return null; } };
// The three reasons for an unfinished read that lie in the text itself and come back in every scan: the report counts
// those files. Any OTHER reason (the time limit, a size limit, a crashed rule, one a later version adds) lost findings.
const NORMAL = new Set(['static_parse_limit', 'obfuscated_instruction_text', 'reference_missing']);
const early = (reasons) => [...new Set(reasons.filter((r) => r && !NORMAL.has(r)))];
const failed = (file) => !/^[01]\n$/.test(read(file));
for (const line of read('names').trim().split('\n')) {
  const [name, slug] = line.split('|');
  const report = json(`${slug}.json`);
  const noReport = failed(`${slug}.rc`) || !(Array.isArray(report?.issues) || Array.isArray(report?.skills));
  const runs = wantSarif ? json(`${slug}.sarif`)?.runs : [];
  const noSarif = wantSarif && (failed(`${slug}.sarif-rc`) || !runs?.length);
  const cut = early([
    ...(report?.skills ?? [report]).map((r) => r?.analysis_completeness).flatMap((c) => [...(c?.ledger_exceptions ?? []), ...(c?.scope_exclusions ?? [])]).map((e) => e.reason_code),
    ...(runs ?? []).flatMap((r) => r.invocations ?? []).flatMap((i) => i.toolExecutionNotifications ?? []).map((n) => n.properties?.reasonCode),
  ]);
  if (cut.length) console.log(`${name} was scanned only in part (${cut.join(', ')})`);
  if (!noReport && !noSarif) continue;
  console.log(`${name} could not be scanned${noReport ? '' : ' for code scanning (its SARIF)'}`);
  console.error(`scan-skills: INCOMPLETE, ${name} could not be scanned. The end of its log:\n${read(`${slug}.log`).trim().split('\n').slice(-5).join('\n')}`);
}
EOF

WORST=0
while IFS='|' read -r _ slug; do
  [ "$(cat "$WORK/$slug.rc" 2>/dev/null)" = 1 ] && WORST=1
done <"$WORK/names"
grep -q . "$WORK/gaps" && WORST=2

# ONE SARIF, ONE RUN. Code scanning rejects an upload holding several runs with the same tool
# and category, so 22 per-skill files under one category would fail every night. Merge every
# target's results into a single run, prefixing each path with where that skill lives.
# Only for a COMPLETE scan, and only what is open: see the header, and the merge below.
if [ -n "$SARIF_DIR" ] && [ "$WORST" -ge 2 ]; then
  echo "scan-skills: no SARIF written, the scan is incomplete" >&2
elif [ -n "$SARIF_DIR" ]; then
  mkdir -p "$SARIF_DIR"
  node - "$WORK" "$SARIF_DIR/skillspector.sarif" <<'EOF' || { echo "the SARIF files could not be merged" | tee -a "$WORK/gaps" >&2; WORST=2; }
const fs = require('node:fs');
const path = require('node:path');
const [dir, out] = process.argv.slice(2);
let merged = null;
const rules = new Map();
for (const line of fs.readFileSync(path.join(dir, 'sarif-targets'), 'utf8').trim().split('\n')) {
  const [slug, where] = line.split('|');
  for (const run of JSON.parse(fs.readFileSync(path.join(dir, `${slug}.sarif`), 'utf8')).runs) {
    if (!merged) merged = { ...run, results: [], invocations: [] };
    for (const r of run.tool?.driver?.rules || []) if (!rules.has(r.id)) rules.set(r.id, r);
    for (const res of run.results || []) {
      // The scanner also lists what the baseline excuses, marked `suppressions`. Code scanning ignores that mark and
      // shows each one as an open alert (361 of 369 on 2027-01-01), so leave them out: the alerts close by themselves.
      if (res.suppressions?.length) continue;
      for (const loc of res.locations || []) {
        const al = loc.physicalLocation?.artifactLocation;
        if (al?.uri) al.uri = `${where}/${al.uri}`;
      }
      merged.results.push(res);
    }
    merged.invocations.push(...(run.invocations || []));
  }
}
merged.tool = { ...merged.tool, driver: { ...merged.tool.driver, rules: [...rules.values()] } };
fs.writeFileSync(out, JSON.stringify({ $schema: 'https://json.schemastore.org/sarif-2.1.0.json', version: '2.1.0', runs: [merged] }, null, 1));
console.error(`scan-skills: wrote ${out} (${merged.results.length} results, one run)`);
EOF
fi

# Summarize. Node is the one runtime every Feybon job already has.
node - "$WORK" "${MD:-}" <<'EOF'
const fs = require('node:fs');
const path = require('node:path');
const [dir, mdOut] = process.argv.slice(2);
const names = fs.readFileSync(path.join(dir, 'names'), 'utf8').trim().split('\n').map((l) => l.split('|'));
const gaps = fs.readFileSync(path.join(dir, 'gaps'), 'utf8').trim().split('\n').filter(Boolean);
const rows = [];
const found = [];
let skills = 0;
let targets = 0;
for (const [name, slug] of names) {
  let rc = 2; // no rc file: the scan died before writing one, which is "could not scan"
  try { rc = Number(fs.readFileSync(path.join(dir, `${slug}.rc`), 'utf8')); } catch {}
  let d = null;
  try { d = JSON.parse(fs.readFileSync(path.join(dir, `${slug}.json`), 'utf8')); } catch {}
  if (!d) { rows.push(`| ${name} | could not scan (exit ${rc}) | – | – | – | – | – |`); continue; }
  targets++;
  // A recursive scan nests one report per skill; a single scan IS the report.
  const reports = d.skills ? d.skills : [d];
  skills += reports.length;
  let active = 0;
  let suppressed = 0;
  let max = 0;
  // The scanner's own count: a file some of its rules could not fully read. It is no finding, and it is not full cover.
  let partial = 0;
  for (const r of reports) {
    const issues = r.issues || [];
    active += issues.length;
    suppressed += r.suppressed_count || 0;
    partial += (r.analysis_completeness?.partially_inspected_files || 0) + (r.analysis_completeness?.entirely_uninspected_files || 0);
    max = Math.max(max, r.risk_assessment?.score ?? 0);
    for (const i of issues) {
      const where = `${i.location?.file ?? '?'}:${i.location?.start_line ?? '?'}`;
      found.push(`| ${name} | ${i.severity} | ${i.category} (${i.id}) | \`${where}\` | ${String(i.finding).replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 120)} |`);
    }
  }
  // rc 2 still writes a JSON report, so the crash has to be named here or it reads as FINDINGS.
  const verdict = rc === 0 ? 'clean' : rc === 1 ? 'FINDINGS' : `could not scan (exit ${rc})`;
  rows.push(`| ${name} | ${verdict} | ${reports.length} | ${active} | ${suppressed} | ${max} | ${partial} |`);
}
const md = [
  '## SkillSpector scan (static, `--no-llm`)',
  '',
  ...(gaps.length
    ? ['**INCOMPLETE: the scan did not cover everything, and the code scanning page was not updated.** A missing or uncovered ' +
         'target is fixed in the target list of `tools/scan-skills.sh`; for a target that could not be scanned, see the run log.', '', ...gaps.map((g) => `- ${g}`), '']
    : []),
  '| Target | Result | Skills | Unexcused findings | Baseline-suppressed | Max risk score | Files read only in part |',
  '|---|---|---|---|---|---|---|',
  ...rows,
  '',
  found.length
    ? ['### Unexcused findings', '', '| Target | Severity | Category | Where | Matched text |', '|---|---|---|---|---|', ...found.slice(0, 60),
       found.length > 60 ? `\n_…and ${found.length - 60} more._` : ''].join('\n')
    : 'No finding outside `.github/skillspector-baseline.yaml`.',
  '',
  'A finding here is either a real problem in a skill or a false positive. Read the matched text. ' +
    'Fix the skill, or add a NARROW rule with its reason to `.github/skillspector-baseline.yaml` in a PR.',
].join('\n');
if (mdOut) fs.writeFileSync(mdOut, `${md}\n`);
else console.error(md);
console.log(`targets=${targets}`);
console.log(`skills=${skills}`);
console.log(`findings=${found.length}`);
EOF

exit "$WORST"
