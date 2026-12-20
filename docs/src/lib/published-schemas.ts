// Every JSON Schema Lattice publishes, by the path its `$id` names under https://lattice.style/schemas/,
// mapped to the repo file that holds it. One origin for every `$id` (#3776): a validator that fetches a
// schema by its id finds the file, because src/pages/schemas/[...name].ts serves each entry here.
// published-schemas.test.ts holds this map, the files and their `$id`s to each other.

export const SCHEMA_ORIGIN = 'https://lattice.style/schemas/';

/** Served path → repo path (from the repo root). `dist/` entries are built by the root `npm run build`. */
export const PUBLISHED_SCHEMAS: Readonly<Record<string, string>> = Object.freeze({
	'base.manifest.schema.json': 'lib/base/base.manifest.schema.json',
	'component.manifest.schema.json': 'lib/components/manifest.schema.json',
	'diagnostics-1.0.schema.json': 'spec/diagnostics.schema.json',
	'finish.manifest.schema.json': 'lib/finishes/finish.schema.json',
	'forms/cell.schema.json': 'lib/forms/schema/cell.schema.json',
	'forms/frame.schema.json': 'lib/forms/schema/frame.schema.json',
	'forms/tile.schema.json': 'lib/forms/schema/tile.schema.json',
	'front-matter.schema.json': 'dist/schemas/front-matter.schema.json',
	'ltt-1.0.schema.json': 'docs/src/lib/battuta/ltt.schema.json',
	'motion.manifest.schema.json': 'lib/motion/motion.schema.json',
	'plugin.schema.json': 'lib/plugins/plugin.schema.json',
	'theme.manifest.schema.json': 'themes/theme.schema.json',
	'ui.manifest.schema.json': 'docs/src/components/ui/ui.manifest.schema.json',
	'use-case.schema.json': 'lib/use-cases/use-case.schema.json',
});
