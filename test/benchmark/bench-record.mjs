// What a blessed baseline says about the run behind its public numbers: the machine, its condition, and a p95.
//
// The owner's rule for public numbers (2026-12-19, command center event d3f0207f): "numbers are only useful if we
// spell out the machine they ran on and the condition it was in and the p95 numbers is what we would want". The
// Requirements page (NFR-PERF-003) prints these blocks through engineering/requirements/requirements.yml.
//
// DESCRIPTIVE, NEVER GATING. `machineFingerprint()` in engine-bench.mjs decides whether two runs compare; nothing
// here feeds it. Load and RAM describe a run and would make every comparison fail if they gated one.
//
// A SEPARATE MODULE, loaded only by `--bless`: perf-nightly copies engine-bench.mjs alone into an older base tree,
// so a static import of a new file would break its base arm. The nightly never blesses.
//
// PUBLIC FILE, so the machine block carries no hostname, username, path or session ID.

import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';

/** The percentile method, written into the baseline next to every value it produced. */
export const PERCENTILE_METHOD = 'nearest-rank';

/** The fewest timed samples a published p95 may come from; fewer and the p95 is close to the maximum. */
export const MIN_P95_SAMPLES = 30;

/**
 * The p-th percentile by the nearest-rank method: sort ascending, take the value at rank ⌈p/100 × n⌉ (1-based).
 * Always a value that was measured, never an interpolation between two.
 * @param {number[]} samples
 * @param {number} p  0 < p ≤ 100
 */
export function percentileNearestRank(samples, p) {
  if (!Array.isArray(samples) || samples.length === 0) throw new Error('percentile of no samples');
  if (!(p > 0 && p <= 100)) throw new Error(`percentile ${p} is outside (0, 100]`);
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil((p / 100) * sorted.length) - 1];
}

/** Which kind of machine ran the bench, from the environment alone. */
export function runnerType(env = process.env) {
  if (env.GITHUB_ACTIONS === 'true') return `GitHub Actions runner (${env.RUNNER_ENVIRONMENT || 'github-hosted'})`;
  if (env.CLAUDE_CODE_REMOTE === 'true') return 'Claude Code cloud sandbox';
  return 'local machine';
}

/**
 * The machine block. `cores` is what Node may use (`availableParallelism`), which in a container can be fewer
 * than the host's CPU count.
 */
export function machineRecord({ osm = os, env = process.env, node = process.versions.node } = {}) {
  return {
    cpu: (osm.cpus()[0]?.model || 'unknown').trim(),
    cores: typeof osm.availableParallelism === 'function' ? osm.availableParallelism() : osm.cpus().length,
    ramGb: Math.round(osm.totalmem() / 2 ** 30),
    os: `${osm.type()} ${osm.release()} (${process.platform}/${process.arch})`,
    node: `v${node}`,
    runner: runnerType(env),
  };
}

/** The cgroup v2 CPU limit: "N CPUs", "none" when cpu.max says max, "unknown" when there is no cpu.max to read. */
export function cpuQuota(read = readCgroupCpuMax) {
  const raw = read();
  if (!raw) return 'unknown';
  const [quota, period] = raw.trim().split(/\s+/);
  if (quota === 'max' || !Number(period)) return 'none';
  return `${Math.round((Number(quota) / Number(period)) * 100) / 100} CPUs`;
}

function readCgroupCpuMax() {
  const f = '/sys/fs/cgroup/cpu.max';
  return existsSync(f) ? readFileSync(f, 'utf8') : '';
}

/** One-minute load average, two decimals. It is this machine's (or VM's) own, as the kernel counts it. */
export function loadNow(osm = os) {
  return Math.round(osm.loadavg()[0] * 100) / 100;
}

/**
 * The condition block: how busy the machine was, how fast it read on the calibration probe, and how many samples
 * stand behind each row.
 */
export function conditionRecord({ calibrationMs, loadBefore, loadAfter, samples, date = new Date(), quota = cpuQuota() }) {
  return {
    date: date.toISOString().slice(0, 10),
    calibrationMs: Math.round(calibrationMs * 1000) / 1000,
    loadBefore,
    loadAfter,
    cpuQuota: quota,
    samplesPerRow: samples,
  };
}
