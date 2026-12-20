// THE SCHEMA ORIGIN HOLDS (#3776). Every JSON Schema in the repo names one origin in its `$id`, and every one of
// them is in the map src/pages/schemas/[...name].ts serves, at the path its `$id` names. A schema with a foreign
// `$id`, or one the site would not serve, fails here.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GET, getStaticPaths } from '../pages/schemas/[...name]';
import { PUBLISHED_SCHEMAS, SCHEMA_ORIGIN } from './published-schemas';

const REPO = path.resolve(__dirname, '../../..');
// Committed files only: a worktree or a build output under the repo is not what ships.
function schemaFiles(): string[] {
	return execFileSync('git', ['ls-files', '*.schema.json', '**/*.schema.json'], { cwd: REPO, encoding: 'utf8' }).split('\n').filter(Boolean);
}

const idOf = (rel: string) => JSON.parse(fs.readFileSync(path.join(REPO, rel), 'utf8')).$id as string | undefined;

// Committed schemas the site does NOT serve yet, each with why. Exact: a listed file that moves, vanishes or gets
// published fails the test below, so an entry cannot outlive its reason.
const UNPUBLISHED: Readonly<Record<string, string>> = {
	// Unpublished until the ui kit ships in S3 (plan #4365); S3 publishes it with the kit and drops this entry.
	// The owner left the call to the command center, 2026-12-20, event 85a521e1-b042-837a-9d9f-c90f3e6d8a10.
	'docs/src/components/ui/ui.manifest.schema.json': 'ui kit S3',
};

describe('published JSON Schemas', () => {
	const committed = [...new Set(schemaFiles())];

	it('finds the schemas it guards (a broken walk is not a clean tree)', () => {
		expect(committed.length).toBeGreaterThanOrEqual(12);
	});

	it('every UNPUBLISHED entry is a committed schema the site does not serve (no stale exception)', () => {
		const served = new Set(Object.values(PUBLISHED_SCHEMAS));
		for (const rel of Object.keys(UNPUBLISHED)) {
			expect(committed, `${rel} is listed in UNPUBLISHED but is not a committed schema`).toContain(rel);
			expect(served.has(rel), `${rel} is published now: drop it from UNPUBLISHED`).toBe(false);
		}
	});

	it.each(committed.filter((rel) => !(rel in UNPUBLISHED)))('%s has an $id on the one origin, and the site serves it there', (rel) => {
		const id = idOf(rel);
		expect(id, `${rel} has no $id`).toBeTypeOf('string');
		expect(id!.startsWith(SCHEMA_ORIGIN), `${rel}: ${id} is not under ${SCHEMA_ORIGIN}`).toBe(true);
		expect(PUBLISHED_SCHEMAS[id!.slice(SCHEMA_ORIGIN.length)], `${id} is not in PUBLISHED_SCHEMAS`).toBe(rel);
	});

	it('the generated front-matter schema names the path the site serves it at', () => {
		expect(PUBLISHED_SCHEMAS['front-matter.schema.json']).toBe('dist/schemas/front-matter.schema.json');
		const generator = fs.readFileSync(path.join(REPO, 'tools', 'build-front-matter-schema.js'), 'utf8');
		expect(generator).toContain(`${SCHEMA_ORIGIN}front-matter.schema.json`);
	});

	it('the route serves every entry at the URL its $id names (needs the root build for front-matter)', async () => {
		const paths = getStaticPaths().map((p) => p.params.name).sort();
		expect(paths).toEqual(Object.keys(PUBLISHED_SCHEMAS).sort());
		const prev = process.cwd();
		process.chdir(path.join(REPO, 'docs'));
		try {
			for (const name of paths) {
				const res = GET({ params: { name } });
				expect(res.headers.get('content-type')).toContain('application/schema+json');
				expect(JSON.parse(await res.text()).$id, name).toBe(`${SCHEMA_ORIGIN}${name}`);
			}
		} finally {
			process.chdir(prev);
		}
	});
});
