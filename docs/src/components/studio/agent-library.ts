/// <reference types="vite/client" />
// The Studio chat agent's reading shelf — the docs its read tools return.
//
// Every entry is a LAZY raw import: Vite emits each doc as its own small chunk and the
// browser fetches one only when the agent calls a read tool for it. Nothing here is on the
// Studio's startup path. The sources are the canonical docs themselves, not copies:
// `lib/components/<bucket>/<name>/<name>.docs.md` (HARD RULE #6's mandated read),
// `design/skills/*.md`, and the base docs for registers and universals. The agent kit
// (`dist/agent-kit/`) is generated from the same files; reading them directly means the
// Studio needs no build step to stay current.

import verbTable from '../../../../design/skills/verbs.json';
import skillSurface from '../../../../lib/authoring/skill-surface.js';
import type { AgentLibrary } from './mastro-agent';

type Loader = () => Promise<string>;

// A plugin's kinds (the charts plugin's chart kinds) keep their docs beside them, so both trees are read.
const componentDocs = import.meta.glob<string>(['../../../../lib/components/*/*/*.docs.md', '../../../../lib/plugins/*/kinds/*/*.docs.md'], {
  query: '?raw',
  import: 'default',
});
const skillDocs = import.meta.glob<string>('../../../../design/skills/*.md', { query: '?raw', import: 'default' });
// The design kit's assembled skills, one SKILL.md per folder (GUIDE_TOPICS offers the core and review ones). These are the
// committed files tools/build-design-kit.mjs writes and the published kit ships, so the chat and
// the kit cannot serve different text (test/unit/tools/design-kit.test.js).
const kitDocs = import.meta.glob<string>('../../../../design/kit/skills/*/SKILL.md', { query: '?raw', import: 'default' });
const designDocs = import.meta.glob<string>(['../../../../design/editorial.md', '../../../../design/design-principles.md'], { query: '?raw', import: 'default' });
const baseDocs = import.meta.glob<string>(['../../../../lib/base/base.docs.md', '../../../../lib/base/base.registers.docs.md'], { query: '?raw', import: 'default' });

function byBasename(map: Record<string, Loader>, suffix: string): Map<string, Loader> {
	const out = new Map<string, Loader>();
	for (const [path, load] of Object.entries(map)) {
		const base = path.split('/').pop() ?? '';
		if (base.endsWith(suffix)) out.set(base.slice(0, -suffix.length), load);
	}
	return out;
}

/** design/kit/skills/<name>/SKILL.md → <name>. */
function byFolder(map: Record<string, Loader>): Map<string, Loader> {
	const out = new Map<string, Loader>();
	for (const [path, load] of Object.entries(map)) out.set(path.split('/').at(-2) ?? '', load);
	return out;
}

const COMPONENTS = byBasename(componentDocs, '.docs.md');
const KIT = byFolder(kitDocs);
const SKILLS = byBasename(skillDocs, '.md');
const DESIGN = byBasename(designDocs, '.md');
const BASE = byBasename(baseDocs, '.docs.md');

// read_guide topic → which doc. Every skill is reachable by its name (GUIDE_TOPICS, built from
// design/skills/index.json, decides which ones the chat is offered); `principles` and
// `editorial` live in design/.
const GUIDE_SOURCE: Record<string, Loader | undefined> = {
	...Object.fromEntries([...SKILLS].filter(([name]) => name !== 'README').map(([name, fn]) => [name, forStudio(withoutFrontMatter(fn), name)])),
	...Object.fromEntries([...KIT].map(([name, fn]) => [name, withoutFrontMatter(fn)])),
	editorial: DESIGN.get('editorial'),
	principles: DESIGN.get('design-principles'),
};

/**
 * A deck skill as the chat reads it: repo-only blocks stripped, plus the "How to act here" table that
 * maps each `lattice` command the skill names to the chat tool that does the same
 * (lib/authoring/skill-surface.js; engineering/decisions/2026-12-05-portable-skills.md).
 */
function forStudio(fn: Loader, name: string): Loader {
	return () => fn().then((t) => skillSurface.forSurface(t, verbTable.verbs, 'studio', `design/skills/${name}.md`));
}

/** A skill's front matter is for indexes, not for the model reading the skill. */
function withoutFrontMatter(fn: Loader): Loader {
	return () => fn().then((t) => String(t ?? '').replace(/^---\n[\s\S]*?\n---\n+/, ''));
}

const memo = new Map<Loader, Promise<string | null>>();
function load(fn: Loader | undefined): Promise<string | null> {
	if (!fn) return Promise.resolve(null);
	let p = memo.get(fn);
	if (!p) {
		p = fn().then(
			(t) => String(t ?? ''),
			() => {
				memo.delete(fn); // a failed fetch (offline) may succeed next turn
				return null;
			},
		);
		memo.set(fn, p);
	}
	return p;
}

export const agentLibrary: AgentLibrary = {
	componentDoc: (name) => load(COMPONENTS.get(name)),
	guide: (topic) => load(GUIDE_SOURCE[topic]),
	registersDoc: () => load(BASE.get('base.registers')),
	universalsDoc: () => load(BASE.get('base')),
};

/** Test seam: which docs the shelf can reach, by kind. */
export function agentLibraryInventory() {
	return { components: [...COMPONENTS.keys()], skills: [...SKILLS.keys()], kit: [...KIT.keys()], design: [...DESIGN.keys()], base: [...BASE.keys()] };
}
