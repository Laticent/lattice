import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import JSZip from 'jszip';

// A package .zip for the Library's Import button: a shipped layout, and on request a shipped palette, each under a name
// no shipped package has.

const require = createRequire(import.meta.url);
const spine = require('../../lib/packages/index.js');
const ROOT = path.resolve(import.meta.dirname, '../..');

function add(zip: JSZip, dir: string, type: 'component' | 'palette', names: string[], name: string): void {
	const files = Object.fromEntries(names.map((f) => [f, fs.readFileSync(path.join(ROOT, dir, f), 'utf8')]));
	const r = spine.readPackage(files, { type, strict: true });
	const out = spine.writePackage({ ...r.pkg, name, manifest: { ...r.pkg.manifest, name } });
	for (const [f, text] of Object.entries(out)) zip.file(`${name}/${f}`, text as string);
}

/** `probe-content`, a component, and with `palette` also `probe-palette`. */
export async function probeZip({ palette = false } = {}): Promise<Buffer> {
	const zip = new JSZip();
	add(zip, 'lib/layouts/statement/content', 'component', ['content.manifest.json', 'content.styles.css', 'content.gallery.md', 'content.docs.md'], 'probe-content');
	if (palette) add(zip, 'palettes/ardesia', 'palette', ['ardesia.manifest.json', 'ardesia.css'], 'probe-palette');
	return zip.generateAsync({ type: 'nodebuffer' });
}
