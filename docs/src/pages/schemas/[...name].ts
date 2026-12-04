// Every published JSON Schema, served at the URL its own `$id` names (https://lattice.style/schemas/<name>),
// so a validator that fetches a schema by its id finds it. The map and its test: src/lib/published-schemas.ts.
// This route only serves the files. Prerendered by `astro build`, which runs after the root `npm run build`
// (docs.yml), so the generated front-matter schema exists.
import fs from 'node:fs';
import path from 'node:path';
import { PUBLISHED_SCHEMAS } from '../../lib/published-schemas';

export const prerender = true;

export function getStaticPaths() {
	return Object.keys(PUBLISHED_SCHEMAS).map((name) => ({ params: { name } }));
}

export function GET({ params }: { params: { name: string } }) {
	const file = path.resolve(process.cwd(), '..', PUBLISHED_SCHEMAS[params.name]);
	if (!fs.existsSync(file)) throw new Error(`schemas/${params.name}: ${file} is missing; run \`npm run build\` at the repo root first`);
	const schema = JSON.parse(fs.readFileSync(file, 'utf8'));
	return new Response(`${JSON.stringify(schema, null, 2)}\n`, { headers: { 'content-type': 'application/schema+json; charset=utf-8' } });
}
