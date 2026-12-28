#!/usr/bin/env node
/**
 * Retire the August `v1.0.0` tag (RELEASE.md, release-day step 3; issue #3449).
 *
 * The August release took the name `v1.0.0` before the first npm release. The owner ruled on
 * 2026-12-27 to delete it, with no rename: GitHub refused both the PAT and the repo token a new
 * tag on the August commit (HTTP 403, runs 52121555797 and 52129497888), most likely because its
 * workflow files differ from main's. The workflow keeps a copy of the release (JSON, body and
 * asset) as a run artifact first. This deletes, in this order, so the Release never points at a
 * deleted tag:
 *
 *   1. GitHub Release 367506518, which must still be on `v1.0.0`;
 *   2. tag `v1.0.0`, which must still name the August commit.
 *
 * Every target is a constant below, and the guard checks each one before any write. It refuses,
 * changing nothing, when `v1.0.0` names another commit, when the release is on any other tag, or
 * when another release is on `v1.0.0`. Each step is skipped when it is already done, so a second
 * run is a no-op that says so. It touches no other tag (`v1.0.0-rc.1`, `@laticent/*`), no other
 * release and no npm state. The commit itself stays in main's history.
 *
 * It writes through the REST API, not `git push`. Run by .github/workflows/retire-august-tag.yml.
 * `--dry-run` prints the plan and writes nothing. Env: GH_TOKEN (never printed), GITHUB_REPOSITORY.
 */

const AUGUST_SHA = '5979ae9743a74b90ebafd464be94d7ec46fb6b9b';
const OLD_TAG = 'v1.0.0';
const RELEASE_ID = 367506518;

class Refusal extends Error {}

/** A REST client over fetch. `request` returns { status, data }; it throws only on a network error. */
function restClient({ token, repo, fetchImpl = fetch }) {
  const base = `https://api.github.com/repos/${repo}`;
  return {
    async request(method, path, body) {
      const res = await fetchImpl(`${base}${path}`, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = text;
      }
      return { status: res.status, data };
    },
  };
}

function fail(what, res) {
  const msg = res.data && typeof res.data === 'object' ? res.data.message : res.data;
  return new Error(`${what}: HTTP ${res.status}${msg ? ` (${msg})` : ''}`);
}

/** The commit a tag names, or null when the tag does not exist. Follows an annotated tag. */
async function tagCommit(gh, tag) {
  const res = await gh.request('GET', `/git/ref/tags/${tag}`);
  if (res.status === 404) return null;
  if (res.status !== 200) throw fail(`read tag ${tag}`, res);
  let obj = res.data.object;
  for (let hops = 0; obj.type === 'tag' && hops < 5; hops++) {
    const t = await gh.request('GET', `/git/tags/${obj.sha}`);
    if (t.status !== 200) throw fail(`read annotated tag ${tag}`, t);
    obj = t.data.object;
  }
  if (obj.type !== 'commit') throw new Refusal(`tag ${tag} names a ${obj.type}, not a commit`);
  return obj.sha;
}

/** Release 367506518, or null once it is deleted. */
async function readRelease(gh) {
  const res = await gh.request('GET', `/releases/${RELEASE_ID}`);
  if (res.status === 404) return null;
  if (res.status !== 200) throw fail(`read release ${RELEASE_ID}`, res);
  return res.data;
}

/** The release published on `v1.0.0`, or null. GitHub allows one published release per tag. */
async function releaseOnOldTag(gh) {
  const res = await gh.request('GET', `/releases/tags/${OLD_TAG}`);
  if (res.status === 404) return null;
  if (res.status !== 200) throw fail(`check releases on ${OLD_TAG}`, res);
  return res.data;
}

/** Read everything, check every guard, and return the steps still to do. Writes nothing. */
async function plan(gh) {
  const oldAt = await tagCommit(gh, OLD_TAG);
  const release = await readRelease(gh);
  if (oldAt && oldAt !== AUGUST_SHA) {
    throw new Refusal(`${OLD_TAG} points at ${oldAt}, not the August commit ${AUGUST_SHA}. It is not the tag this job retires`);
  }
  if (release && release.tag_name !== OLD_TAG) {
    throw new Refusal(`GitHub Release ${RELEASE_ID} is on tag ${release.tag_name}, not ${OLD_TAG}`);
  }
  if (oldAt) {
    const other = await releaseOnOldTag(gh);
    if (other && other.id !== RELEASE_ID) throw new Refusal(`release ${other.id} is also on ${OLD_TAG}; neither is deleted`);
  }
  return { deleteRelease: Boolean(release), deleteTag: Boolean(oldAt), release };
}

async function run(gh, { dryRun = false, log = console.log } = {}) {
  const p = await plan(gh);
  if (p.release) log(`plan: release ${RELEASE_ID} "${p.release.name}" is on ${p.release.tag_name}`);
  if (!p.deleteRelease && !p.deleteTag) {
    log(`nothing to do: release ${RELEASE_ID} and tag ${OLD_TAG} are already gone.`);
    return { changed: [] };
  }
  const steps = [
    [p.deleteRelease, `delete release ${RELEASE_ID}`, `release ${RELEASE_ID} already gone`],
    [p.deleteTag, `delete tag ${OLD_TAG} (${AUGUST_SHA})`, `tag ${OLD_TAG} already gone`],
  ];
  for (const [todo, doing, done] of steps) log(`${todo ? 'do  ' : 'skip'}: ${todo ? doing : done}`);
  if (dryRun) {
    log('dry run: nothing written.');
    return { changed: [] };
  }
  const changed = [];
  try {
    await apply(gh, p, changed);
  } catch (err) {
    err.changed = changed;
    throw err;
  }
  log(`done: ${changed.join(', ')}.`);
  return { changed };
}

/** The writes, in the safe order: the release, then its tag. Pushes each finished step onto `changed`. */
async function apply(gh, p, changed) {
  if (p.deleteRelease) {
    const res = await gh.request('DELETE', `/releases/${RELEASE_ID}`);
    // 404: someone else deleted it between the plan and this write. Safe, but not this run's change.
    if (res.status === 204) changed.push('deleteRelease');
    else if (res.status !== 404) throw fail(`delete release ${RELEASE_ID}`, res);
  }
  if (p.deleteTag) {
    // Delete the tag only when no release is on it, ours included: a release on a deleted tag is broken.
    const left = await releaseOnOldTag(gh);
    if (left) throw new Refusal(`release ${left.id} is still on ${OLD_TAG}; ${OLD_TAG} kept`);
    const res = await gh.request('DELETE', `/git/refs/tags/${OLD_TAG}`);
    if (res.status !== 204) throw fail(`delete tag ${OLD_TAG}`, res);
    changed.push('deleteTag');
  }
}

async function main() {
  const token = process.env.GH_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token) throw new Refusal('GH_TOKEN is not set (the job passes its github.token)');
  if (!repo) throw new Refusal('GITHUB_REPOSITORY is not set');
  await run(restClient({ token, repo }), { dryRun: process.argv.includes('--dry-run') });
}

if (require.main === module) {
  main().catch((err) => {
    const done = err.changed?.length ? `Already done before the failure: ${err.changed.join(', ')}.` : 'Nothing was changed.';
    console.log(`::error::retire-august-tag: ${err.message}. ${done} A re-run picks up where this stopped.`);
    process.exit(1);
  });
}

module.exports = { AUGUST_SHA, OLD_TAG, RELEASE_ID, Refusal, plan, run, restClient };
