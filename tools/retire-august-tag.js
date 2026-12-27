#!/usr/bin/env node
/**
 * Retire the August `v1.0.0` tag (RELEASE.md, release-day step 3; issue #3449).
 *
 * The August release took the name `v1.0.0` before the first npm release. This
 * relabels it, in this order, so a failure midway never leaves the release on a
 * deleted tag:
 *
 *   1. create tag `v0.9.0` at the August commit;
 *   2. move GitHub Release 367506518 onto `v0.9.0`, rename it `v0.9.0`, mark it a pre-release;
 *   3. delete tag `v1.0.0`.
 *
 * Every target is a constant below, and the guard checks each one before any write. It refuses,
 * changing nothing, when `v1.0.0` or `v0.9.0` exists at another commit, or when the release is on
 * any tag but those two. Each step is skipped when it is already done, so a second run is a no-op
 * that says so. It touches no other tag (`v1.0.0-rc.1`, `@laticent/*`) and no npm state.
 *
 * It writes through the REST API, not `git push`: no hooks run and no checkout is needed.
 * Run by .github/workflows/retire-august-tag.yml. `--dry-run` prints the plan and writes nothing.
 * Env: GH_TOKEN (never printed), GITHUB_REPOSITORY (owner/name).
 */

const AUGUST_SHA = '5979ae9743a74b90ebafd464be94d7ec46fb6b9b';
const OLD_TAG = 'v1.0.0';
const NEW_TAG = 'v0.9.0';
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

async function readRelease(gh) {
  const res = await gh.request('GET', `/releases/${RELEASE_ID}`);
  if (res.status === 404) throw new Refusal(`GitHub Release ${RELEASE_ID} does not exist`);
  if (res.status !== 200) throw fail(`read release ${RELEASE_ID}`, res);
  return res.data;
}

/** Read everything, check every guard, and return the steps still to do. Writes nothing. */
async function plan(gh) {
  const [oldAt, newAt, release] = [await tagCommit(gh, OLD_TAG), await tagCommit(gh, NEW_TAG), await readRelease(gh)];
  if (oldAt && oldAt !== AUGUST_SHA) {
    throw new Refusal(`${OLD_TAG} points at ${oldAt}, not the August commit ${AUGUST_SHA}. It is not the tag this job retires`);
  }
  if (newAt && newAt !== AUGUST_SHA) {
    throw new Refusal(`${NEW_TAG} already exists at ${newAt}, not the August commit ${AUGUST_SHA}`);
  }
  if (release.tag_name !== OLD_TAG && release.tag_name !== NEW_TAG) {
    throw new Refusal(`GitHub Release ${RELEASE_ID} is on tag ${release.tag_name}, not ${OLD_TAG} or ${NEW_TAG}`);
  }
  if (oldAt) {
    // GitHub allows one published release per tag, so a release on v1.0.0 other than ours would
    // block the delete. Refuse now, before any write, rather than after the move.
    const other = await gh.request('GET', `/releases/tags/${OLD_TAG}`);
    if (other.status === 200 && other.data.id !== RELEASE_ID) {
      throw new Refusal(`release ${other.data.id} is also on ${OLD_TAG}, so it cannot be deleted`);
    }
    if (other.status !== 200 && other.status !== 404) throw fail(`check releases on ${OLD_TAG}`, other);
  }
  const releaseDone = release.tag_name === NEW_TAG && release.name === NEW_TAG && release.prerelease === true;
  return {
    createTag: !newAt,
    moveRelease: !releaseDone,
    deleteTag: Boolean(oldAt),
    release: { tag: release.tag_name, name: release.name, prerelease: release.prerelease },
  };
}

async function run(gh, { dryRun = false, log = console.log } = {}) {
  const p = await plan(gh);
  log(`plan: release ${RELEASE_ID} is on ${p.release.tag} (name "${p.release.name}", prerelease ${p.release.prerelease})`);
  if (!p.createTag && !p.moveRelease && !p.deleteTag) {
    log(`nothing to do: ${NEW_TAG} is at ${AUGUST_SHA}, release ${RELEASE_ID} is the ${NEW_TAG} pre-release, and ${OLD_TAG} is gone.`);
    return { changed: [] };
  }
  const steps = [
    [p.createTag, `create tag ${NEW_TAG} at ${AUGUST_SHA}`, `tag ${NEW_TAG} already at ${AUGUST_SHA}`],
    [p.moveRelease, `move release ${RELEASE_ID} to ${NEW_TAG}, name it ${NEW_TAG}, mark it a pre-release`, `release ${RELEASE_ID} already the ${NEW_TAG} pre-release`],
    [p.deleteTag, `delete tag ${OLD_TAG}`, `tag ${OLD_TAG} already gone`],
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

/** The writes, in the safe order. Pushes each finished step onto `changed`. */
async function apply(gh, p, changed) {
  if (p.createTag) {
    const res = await gh.request('POST', '/git/refs', { ref: `refs/tags/${NEW_TAG}`, sha: AUGUST_SHA });
    if (res.status !== 201) throw fail(`create tag ${NEW_TAG}`, res);
    changed.push('createTag');
  }
  if (p.moveRelease) {
    const res = await gh.request('PATCH', `/releases/${RELEASE_ID}`, {
      tag_name: NEW_TAG,
      name: NEW_TAG,
      prerelease: true,
      make_latest: 'false',
    });
    if (res.status !== 200) throw fail(`move release ${RELEASE_ID}`, res);
    changed.push('moveRelease');
  }
  if (p.deleteTag) {
    // Delete only once the release has left the tag, and only if no release is on it at all.
    const release = await readRelease(gh);
    if (release.tag_name !== NEW_TAG) throw new Refusal(`release ${RELEASE_ID} is still on ${release.tag_name}; ${OLD_TAG} kept`);
    const other = await gh.request('GET', `/releases/tags/${OLD_TAG}`);
    if (other.status === 200) throw new Refusal(`release ${other.data.id} is on ${OLD_TAG}; ${OLD_TAG} kept`);
    if (other.status !== 404) throw fail(`check releases on ${OLD_TAG}`, other);
    const res = await gh.request('DELETE', `/git/refs/tags/${OLD_TAG}`);
    if (res.status !== 204) throw fail(`delete tag ${OLD_TAG}`, res);
    changed.push('deleteTag');
  }
}

async function main() {
  const token = process.env.GH_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token) throw new Refusal('GH_TOKEN is not set (the AUTOMATION_PAT secret in the automation environment)');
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

module.exports = { AUGUST_SHA, OLD_TAG, NEW_TAG, RELEASE_ID, Refusal, plan, run, restClient };
