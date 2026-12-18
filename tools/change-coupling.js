#!/usr/bin/env node
/**
 * Change coupling — files that keep changing together in git history, even when nothing in the code formally links them.
 *
 * A high co-change count between two files that AREN'T structurally coupled is a
 * signal of a hidden/implicit dependency (e.g. a manifest and its transform
 * that always need updating in lockstep) — the "logical coupling" idea from
 * Michael Feathers / Adam Tornhill's "Your Code as a Crime Scene."
 *
 * Reads `git log --name-only`, groups changed files per commit (merges
 * excluded — a merge's file list is the union of two branches' independent
 * work, not one logical change), and counts how often each PAIR of files
 * appears in the same commit. Reported alongside each file's raw change
 * count (churn) so a pair's co-change count can be read against its base rate.
 *
 * CAVEAT: this is only as good as the git history available. A shallow
 * clone (`git rev-parse --is-shallow-repository`) truncates the signal —
 * the tool still runs, but reports a low commit count so the result reads
 * as illustrative, not authoritative. Run somewhere with full history
 * (`git fetch --unshallow`) for a trustworthy picture.
 *
 * A shallow clone's boundary commits (listed in `.git/shallow`) have no
 * parent here, so `git log` shows each one adding the WHOLE tree: 12,966
 * files on 2026-12-13, about 84M pairs, past V8's Map limit of 2^24
 * entries ("RangeError: Map maximum size exceeded"). Their file lists say
 * nothing about co-change, so they are skipped.
 *
 * Usage:
 *   node tools/change-coupling.js                    # print top pairs
 *   node tools/change-coupling.js --json              # machine-readable
 *   node tools/change-coupling.js --since=2025-01-01  # limit the window
 *   node tools/change-coupling.js --min-co-changes=3  # noise floor
 *   node tools/change-coupling.js --top=30            # how many pairs to show
 */

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

// Paths we consider "source" for coupling purposes — generated artifacts,
// vendored files, and renders would only manufacture noise (they co-change
// with everything, by construction).
const DEFAULT_INCLUDE = /^(lib|tools|test|docs\/src)\//;
// Rendered/generated artifacts co-change with their sources BY CONSTRUCTION —
// committed gallery/baseline PDFs and esbuild *.generated.js bundles would
// dominate the pair list with information-free 100% couplings (the first
// full-history run proved it: the top ~25 pairs were all gallery PDFs).
const DEFAULT_EXCLUDE = /(^|\/)(dist|node_modules|\.scratch)\/|\.pdf$|\.generated\.js$/;

function parseArgs(argv) {
  const args = { json: false, since: null, minCoChanges: 3, top: 40 };
  for (const arg of argv) {
    if (arg === '--json') args.json = true;
    else if (arg.startsWith('--since=')) args.since = arg.slice('--since='.length);
    else if (arg.startsWith('--min-co-changes=')) args.minCoChanges = Number(arg.slice('--min-co-changes='.length));
    else if (arg.startsWith('--top=')) args.top = Number(arg.slice('--top='.length));
  }
  return args;
}

/** Parse `git log --name-only --pretty=format:@@%H` output into per-commit file lists. */
function parseGitLog(raw, { include = DEFAULT_INCLUDE, exclude = DEFAULT_EXCLUDE, skip = new Set() } = {}) {
  const commits = [];
  let current = null;
  for (const line of raw.split('\n')) {
    if (line.startsWith('@@')) {
      const hash = line.slice(2);
      current = skip.has(hash) ? null : { hash, files: [] };
      if (current) commits.push(current);
      continue;
    }
    const file = line.trim();
    if (!file || !current) continue;
    if (include.test(file) && !exclude.test(file)) current.files.push(file);
  }
  // A commit that touched zero in-scope files (or exactly one — nothing to
  // co-change with) contributes no pairs; keep it out of the working set.
  return commits.filter((c) => c.files.length >= 2);
}

/** Given per-commit file lists, count file-level churn and pairwise co-changes. */
function computeCoupling(commits) {
  const fileChangeCounts = new Map();
  const pairCounts = new Map();

  for (const { files } of commits) {
    const unique = [...new Set(files)].sort();
    for (const f of unique) fileChangeCounts.set(f, (fileChangeCounts.get(f) || 0) + 1);
    for (let i = 0; i < unique.length; i++) {
      for (let j = i + 1; j < unique.length; j++) {
        const key = `${unique[i]}\u0000${unique[j]}`;
        pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
      }
    }
  }

  const pairs = [...pairCounts.entries()].map(([key, coChanges]) => {
    const [a, b] = key.split('\u0000');
    const changesA = fileChangeCounts.get(a);
    const changesB = fileChangeCounts.get(b);
    // Jaccard-style confidence: how much of EITHER file's total churn this
    // pair accounts for. 1.0 means the two files never change apart.
    const confidence = coChanges / (changesA + changesB - coChanges);
    return { a, b, coChanges, changesA, changesB, confidence };
  });

  return { fileChangeCounts, pairs };
}

function collectGitLog({ since }) {
  const gitArgs = ['log', '--no-merges', '--name-only', '--pretty=format:@@%H'];
  if (since) gitArgs.push(`--since=${since}`);
  return execFileSync('git', gitArgs, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1024 * 1024 * 64 });
}

/** The shallow clone's boundary commits: each one shows the whole tree as added, so it carries no co-change signal. */
function shallowBoundary() {
  try {
    const file = execFileSync('git', ['rev-parse', '--git-path', 'shallow'], { cwd: ROOT, encoding: 'utf8' }).trim();
    return new Set(fs.readFileSync(path.resolve(ROOT, file), 'utf8').split('\n').filter(Boolean));
  } catch {
    return new Set();
  }
}

function isShallow() {
  try {
    return execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: ROOT, encoding: 'utf8' }).trim() === 'true';
  } catch {
    return false;
  }
}

function run({ since = null, minCoChanges = 3, top = 40 } = {}) {
  const raw = collectGitLog({ since });
  const commits = parseGitLog(raw, { skip: shallowBoundary() });
  const { fileChangeCounts, pairs } = computeCoupling(commits);

  const topPairs = pairs
    .filter((p) => p.coChanges >= minCoChanges)
    .sort((x, y) => y.coChanges - x.coChanges || y.confidence - x.confidence)
    .slice(0, top);

  const topChurn = [...fileChangeCounts.entries()]
    .map(([file, changes]) => ({ file, changes }))
    .sort((x, y) => y.changes - x.changes)
    .slice(0, top);

  return {
    commitsAnalyzed: commits.length,
    shallowClone: isShallow(),
    filesTracked: fileChangeCounts.size,
    pairsAboveThreshold: topPairs.length,
    topPairs,
    topChurn,
  };
}

function printReport(report) {
  console.log('=== CHANGE COUPLING ===');
  console.log(`Commits analyzed: ${report.commitsAnalyzed}${report.shallowClone ? '  (SHALLOW CLONE — signal is truncated)' : ''}`);
  console.log(`Files tracked: ${report.filesTracked}\n`);

  console.log('Most-coupled file pairs (co-change count, confidence):');
  for (const p of report.topPairs) {
    console.log(`  ${p.coChanges.toString().padStart(3)}  ${(p.confidence * 100).toFixed(0).padStart(3)}%  ${p.a}  <->  ${p.b}`);
  }
  if (!report.topPairs.length) console.log('  (none above threshold)');

  console.log('\nHighest-churn files:');
  for (const f of report.topChurn.slice(0, 15)) {
    console.log(`  ${f.changes.toString().padStart(4)}  ${f.file}`);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const report = run(args);
  if (args.json) console.log(JSON.stringify(report, null, 2));
  else printReport(report);
}

if (require.main === module) main();

module.exports = { parseGitLog, computeCoupling, run };
