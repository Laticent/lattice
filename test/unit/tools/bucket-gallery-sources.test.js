/**
 * Gate: a generated bucket gallery's source .md can't go stale.
 *
 * Each generated bucket gallery (lib/components/<bucket>/<bucket>.gallery.md) is what
 * composeBucketGallery() writes from the live manifests (tools/build-bucket-galleries.js).
 * Comparing the two is pure and render-free, so it runs here, in `npm test`, and blocks
 * every PR. It used to run only in the nightly integration tier
 * (test/integration/components/bucket-galleries.test.js), and #4071 merged with the
 * statement and connect galleries out of step with their manifests: a sample gained
 * `title=`, the committed .md put it after the generated `footer=`, the composer puts it
 * first, and no PR gate compared them. The nightly went red the next night. The PDF
 * page counts stay in the nightly: they need the rendered PDFs.
 *
 * Same contract as test/unit/tools/showcase-galleries.test.js for the showcase decks.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadAll, groupByBucket, BUCKETS } = require('../../../lib/components');
const {
  composeBucketGallery,
  bucketGalleryMarkdownPath,
  isBucketGalleryAuthored,
} = require('../../../tools/build-bucket-galleries');

describe('bucket gallery sources', () => {
  const groups = groupByBucket(loadAll());

  for (const bucket of BUCKETS) {
    const manifests = groups[bucket] || [];
    // A hand-authored gallery (galleryAuthored marker) is its own source; an empty bucket
    // has no gallery. Both are properties of the tree, so no test is generated for them.
    if (manifests.length === 0 || isBucketGalleryAuthored(bucket)) continue;

    test(`${bucket}: committed .md matches what the manifests compose`, () => {
      const mdPath = bucketGalleryMarkdownPath(bucket);
      assert.ok(
        fs.existsSync(mdPath),
        `bucket gallery missing: ${path.relative(process.cwd(), mdPath)} — run \`npm run build:bucket-galleries\``,
      );
      assert.equal(
        fs.readFileSync(mdPath, 'utf8'),
        composeBucketGallery(bucket, manifests),
        `${bucket} gallery .md drifted from manifests — run \`npm run build:bucket-galleries\``,
      );
    });
  }

  test('at least one bucket gallery is generated, so the loop above checks something', () => {
    const generated = BUCKETS.filter(
      (b) => (groups[b] || []).length > 0 && !isBucketGalleryAuthored(b),
    );
    assert.ok(generated.length > 0, 'no generated bucket gallery found: the freshness gate would be vacuous');
  });
});
