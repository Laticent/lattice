// Copy the generated plain-Markdown layout reference into the site's
// public/ dir so it ships as a static download at /layouts.md.
// (The browsable, themable edition is the Astro component pages under
// /components/ — built from the manifests at site-build time, not
// staged here.) The .md is generated from the manifests by
// tools/build-docs-portal.js and committed under dist/docs/; this just
// stages it for the Astro build.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rebaseLinks } from './md-twins.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoReference = join(here, '..', '..', 'dist', 'docs');
const publicDir = join(here, '..', 'public');

mkdirSync(publicDir, { recursive: true });

let copied = 0;
for (const name of ['layouts.md']) {
	const src = join(repoReference, name);
	if (!existsSync(src)) {
		console.error(`sync-portal: missing ${src} — run \`npm run docs:portal\` in the repo root.`);
		process.exit(1);
	}
	// The reference links design docs and gallery PDFs relative to where it is generated
	// (dist/docs/), which resolve in the repo and 404 on the site: about 160 dead links, served
	// for as long as the file has been, and found when #3207 began pointing agents at it. Resolve
	// them against that location, which turns each into the file on GitHub.
	writeFileSync(join(publicDir, name), rebaseLinks(readFileSync(src, 'utf8'), `dist/docs/${name}`));
	copied++;
}

// Stage the committed gallery PDF so the site serves it at /gallery.pdf —
// the landing hero's "skim a finished deck" link and the introduction's
// "See it first" link both point here. The PDF's source of truth stays the
// baseline-deck fixture (rebuilt with the galleries, HARD RULE #8); this is
// a staged copy, gitignored like layouts.md above.
const galleryPdf = join(here, '..', '..', 'test', 'integration', 'baseline-decks', 'gallery.pdf');
if (!existsSync(galleryPdf)) {
	console.error(`sync-portal: missing ${galleryPdf} — the committed gallery fixture is gone.`);
	process.exit(1);
}
copyFileSync(galleryPdf, join(publicDir, 'gallery.pdf'));
copied++;
// Stage the finished decks the home page links to (the hero's "See a finished deck" and the close's
// four rooms, sections.tsx CLOSE_DECKS), so each opens as a PDF on our own site, never GitHub's file
// viewer (owner, #3765). The committed exemplar is the source of truth (the nightly bless renders
// it); this is a staged, gitignored copy at /examples/<name>.pdf.
const exemplarDir = join(here, '..', '..', 'exemplars');
mkdirSync(join(publicDir, 'examples'), { recursive: true });
for (const path of [
	'corporate/board-update',
	'corporate/sales-deck',
	'academic/lecture',
	'nonprofit/impact-annual-report',
	'government-public/policy-briefing',
]) {
	const pdf = join(exemplarDir, `${path}.pdf`);
	if (!existsSync(pdf)) {
		console.error(`sync-portal: missing ${pdf} — a home-page room deck is gone.`);
		process.exit(1);
	}
	copyFileSync(pdf, join(publicDir, 'examples', `${path.split('/').pop()}.pdf`));
	copied++;
}
// Stage the Studio's getting-started screenshots at /studio-samples/getting-started/, for the sample deck
// of that name (docs/src/components/studio/decks.ts). The committed copy lives beside its example deck,
// examples/media/getting-started/, so the CLI and the Studio draw the same files; this is a staged,
// gitignored copy.
const studioShots = join(here, '..', '..', 'examples', 'media', 'getting-started');
if (!existsSync(studioShots)) {
	console.error(`sync-portal: missing ${studioShots} — the getting-started deck's screenshots are gone.`);
	process.exit(1);
}
rmSync(join(publicDir, 'studio-samples', 'getting-started'), { recursive: true, force: true });
cpSync(studioShots, join(publicDir, 'studio-samples', 'getting-started'), { recursive: true });
copied++;
// Stage the docs' own example decks (the getting-started page's "See it as a deck"). The nightly
// bless is the one writer of examples/*.pdf, so a deck merged today has its PDF from the next bless
// on; until then the build warns rather than fails, and the link waits for that night.
for (const name of ['getting-started']) {
	const pdf = join(here, '..', '..', 'examples', `${name}.pdf`);
	if (!existsSync(pdf)) {
		console.warn(`sync-portal: ${pdf} is not blessed yet — /examples/${name}.pdf serves after the next nightly bless.`);
		continue;
	}
	copyFileSync(pdf, join(publicDir, 'examples', `${name}.pdf`));
	copied++;
}
// Stage the agent pack (tools/build-agent-kit.mjs → dist/agent-kit/) at /agents/, so an agent
// that starts at /llms.txt never leaves the domain: /agents/start.md, one file per layout under
// /agents/layouts/, the craft guides under /agents/skills/, the checker at
// /agents/review/check.mjs. The SAME tree is published to Laticent/kits as ai/, and the kit build
// fails on a link that leaves it, so every link resolves in both places
// (engineering/decisions/2026-11-17-agent-pack.md §4). Gitignored like layouts.md above.
const agentKit = join(here, '..', '..', 'dist', 'agent-kit');
if (!existsSync(join(agentKit, 'start.md'))) {
	console.error(`sync-portal: missing ${join(agentKit, 'start.md')} — run \`npm run build\` in the repo root.`);
	process.exit(1);
}
rmSync(join(publicDir, 'agents'), { recursive: true, force: true });
cpSync(agentKit, join(publicDir, 'agents'), { recursive: true });
copied++;
console.log(`sync-portal: staged ${copied} file(s) into public/.`);
