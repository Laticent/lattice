import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { approvalHash, approvalHashV2, catalogFromComponents, openDoc, parseLensRegistry } from '@/lib/lente';
import { latticeCutAdapter } from '../../../../lib/core/lente-cut.mjs';

/** The deck the panel reads: front matter `fm` and the slides. */
const deckOf = (fm: string, list: string[]) => `---\n${fm}\n---\n\n${list.join('\n\n---\n\n')}\n`;
/** The v2 hash Approve writes (Lente note §4.1). */
const v2 = (fm: string, list: string[]) => approvalHashV2(openDoc(latticeCutAdapter, deckOf(fm, list)), 'brief');

import { LensesPanel } from './LensesPanel';

// The human-in-the-loop control center. These assert the loop the whole feature exists to enforce: a
// machine SUGGESTS, the author sees each proposal + reason, edits by hand, PREVIEWS, and only then can
// APPROVE — and only an approved view is readable. Writes are asserted at the callback boundary (the
// shell funnels them to the library + undo); the panel is pure presentation over @laticent/lente.

const catalog = catalogFromComponents([
	{ name: 'title', bucket: 'anchor', function: 'anchor', form: 'bookend' },
	{ name: 'kpi', bucket: 'evidence', function: 'evidence', form: 'metric' },
	{ name: 'quote', bucket: 'connect', function: 'statement', form: 'pull' },
	{ name: 'closing', bucket: 'anchor', function: 'anchor', form: 'bookend' },
]);
const slides = [
	'<!-- @meta{layout=title} -->\n# Cover',
	'<!-- @meta{layout=kpi} -->\n# The number',
	'<!-- @meta{layout=quote} -->\n# A voice',
	'<!-- @meta{layout=closing} -->\n# The ask',
];

function setup(fm: string, over: Partial<React.ComponentProps<typeof LensesPanel>> = {}) {
	const onWriteRegistry = vi.fn();
	const onTag = vi.fn();
	const onPreview = vi.fn();
	const onRemoveLens = vi.fn();
	const src = over.source ?? deckOf(fm, over.slides ?? slides);
	render(<LensesPanel source={src} slides={slides} registry={parseLensRegistry(fm)} catalog={catalog} activeLens="full" onPreview={onPreview} onWriteRegistry={onWriteRegistry} onTag={onTag} onRemoveLens={onRemoveLens} {...over} />);
	return { onWriteRegistry, onTag, onPreview, onRemoveLens };
}

describe('LensesPanel — add a reader view', () => {
	it('offers the reader archetypes and appends the picked one to the registry (empty + unapproved)', async () => {
		const user = userEvent.setup();
		const { onWriteRegistry } = setup(''); // no registry yet
		await user.click(screen.getByRole('button', { name: /Add a reader view/ }));
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		expect(onWriteRegistry).toHaveBeenCalledTimes(1);
		const [, reg] = onWriteRegistry.mock.calls[0];
		expect(reg.lenses.map((l: { id: string }) => l.id)).toEqual(['full', 'brief']);
		expect(reg.lenses.find((l: { id: string }) => l.id === 'brief').approved).toBeUndefined();
	});

	it('a single-slide archetype (the ask) is written with single: true', async () => {
		const user = userEvent.setup();
		const { onWriteRegistry } = setup('');
		await user.click(screen.getByRole('button', { name: /Add a reader view/ }));
		await user.click(screen.getByRole('button', { name: /The ask/ }));
		const [, reg] = onWriteRegistry.mock.calls[0];
		expect(reg.lenses.find((l: { id: string }) => l.id === 'ask')).toMatchObject({ base: 'none', single: true });
	});

	it('does not re-offer a lens that already exists', async () => {
		const user = userEvent.setup();
		setup('lenses:\n  brief: { label: "Bottom line", base: none }');
		await user.click(screen.getByRole('button', { name: /Add a reader view/ }));
		expect(screen.queryByText(/Headline metrics/i)).not.toBeInTheDocument(); // brief blurb — absent
		expect(screen.getByText(/The throughline/i)).toBeInTheDocument(); // story blurb — present
	});
});

describe('LensesPanel — suggest + membership', () => {
	it('surfaces per-slide suggestions BY TITLE with a reason, and Accept-all writes the tags', async () => {
		const user = userEvent.setup();
		const { onTag } = setup('lenses:\n  brief: { label: "Bottom line", base: none }');
		await user.click(screen.getByRole('button', { name: /Bottom line/ })); // expand the row
		// brief suggests the bookends (title/closing) + the metric (kpi) — never the connect quote. Each
		// proposal is shown by the slide's TITLE (legible to a non-engineer), not its _class token: the
		// suggestion reads `Add "Cover"`, and the manual list row is titled "Cover" too (two matches).
		expect(screen.getByText(/suggestion/i)).toBeInTheDocument();
		expect(screen.getAllByText(/Cover/).length).toBeGreaterThanOrEqual(2);
		expect(screen.getByRole('button', { name: /Cover/ })).toBeInTheDocument(); // the manual slide row, by title
		await user.click(screen.getByRole('button', { name: 'Accept all' }));
		expect(onTag).toHaveBeenCalledTimes(1);
		const [, changes] = onTag.mock.calls[0];
		expect(changes.map((c: { index: number }) => c.index).sort()).toEqual([0, 1, 3]); // title, kpi, closing
		for (const c of changes) expect(c).toMatchObject({ lensId: 'brief', member: true, base: 'none' });
	});

	it('reads a slide written as a @meta record the same as a _class comment (the engine\'s own class reader)', async () => {
		const user = userEvent.setup();
		const records = slides.map((s) => s.replace(/<!-- _class: ([a-z-]+) -->/, '<!-- @meta{layout=$1} -->'));
		const { onTag } = setup('lenses:\n  brief: { label: "Bottom line", base: none }', { slides: records });
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(screen.getByRole('button', { name: 'Accept all' }));
		const [, changes] = onTag.mock.calls[0];
		expect(changes.map((c: { index: number }) => c.index).sort()).toEqual([0, 1, 3]); // title, kpi, closing
	});
	it('a comment that sets two directives proposes nothing, because the engine applies no class there', async () => {
		const user = userEvent.setup();
		// The engine renders `data-footer="Q3\n_class: kpi"` and no kpi class, so the slide is not a headline metric.
		const folded = [slides[0], '<!-- footer: Q3\n_class: kpi -->\n# The number', slides[2], slides[3]];
		const { onTag } = setup('lenses:\n  brief: { label: "Bottom line", base: none }', { slides: folded });
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(screen.getByRole('button', { name: 'Accept all' }));
		const [, changes] = onTag.mock.calls[0];
		expect(changes.map((c: { index: number }) => c.index).sort()).toEqual([0, 3]); // title, closing; not the folded kpi
	});
	it('a base:all lens (evidence) proposes DROPS with base all + member false', async () => {
		const user = userEvent.setup();
		const { onTag } = setup('lenses:\n  evidence: { label: "The evidence", base: all }');
		await user.click(screen.getByRole('button', { name: /The evidence/ }));
		await user.click(screen.getByRole('button', { name: 'Accept all' }));
		const [, changes] = onTag.mock.calls[0];
		// evidence drops the connect quote (index 2) — as a base:all EXCLUDE.
		expect(changes).toContainEqual({ index: 2, lensId: 'evidence', member: false, base: 'all' });
	});

	it('a manual slide toggle writes a single tag change', async () => {
		const user = userEvent.setup();
		const { onTag } = setup('lenses:\n  brief: { label: "Bottom line", base: none }');
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(screen.getByRole('button', { name: /A voice/ })); // toggle slide 3 (the quote) in
		expect(onTag).toHaveBeenCalledTimes(1);
		expect(onTag.mock.calls[0][1]).toEqual([{ index: 2, lensId: 'brief', member: true, base: 'none' }]);
	});

	it('a single lens keeps EXTRA tagged slides removable (the strand bug is fixed)', async () => {
		const user = userEvent.setup();
		// ask is single; two slides carry the tag. The projection shows one, but BOTH checkboxes must be
		// checked-and-removable — else the author strands a tag they can't clear.
		const twoTagged = ['<!-- @meta{layout=title} -->\n<!-- @meta{lens=ask} -->\n# Cover', '<!-- @meta{layout=closing} -->\n<!-- @meta{lens=ask} -->\n# The ask'];
		const { onTag } = setup('lenses:\n  ask: { label: "The ask", base: none, single: true }', { slides: twoTagged });
		await user.click(screen.getByRole('button', { name: /The ask/ }));
		// The SECOND tagged slide is checked (aria-pressed) yet marked "not shown" (single cap), and
		// toggling it REMOVES the tag (member:false) — it isn't stranded.
		const second = screen.getByRole('button', { name: /The ask.*not shown/i, pressed: true });
		await user.click(second);
		expect(onTag.mock.calls[0][1]).toEqual([{ index: 1, lensId: 'ask', member: false, base: 'none' }]);
	});
});

describe('LensesPanel — approval gate (the human control)', () => {
	const tagged = ['<!-- @meta{layout=title} -->\n# Cover', '<!-- @meta{layout=kpi} -->\n<!-- @meta{lens=brief} -->\n# The number'];
	const fm = 'lenses:\n  brief: { label: "Bottom line", base: none }';

	it('Approve is GATED on preview — locked until the author previews, then binds the content hash', async () => {
		const user = userEvent.setup();
		const onWriteRegistry = vi.fn();
		const onPreview = vi.fn();
		render(<LensesPanel source={deckOf(fm, tagged)} slides={tagged} registry={parseLensRegistry(fm)} catalog={catalog} activeLens="full" onPreview={onPreview} onWriteRegistry={onWriteRegistry} onTag={() => {}} onRemoveLens={() => {}} />);
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		expect(screen.getByText('Draft')).toBeInTheDocument(); // short status pill (full meaning in its tooltip)
		// Before previewing, Approve is withheld — a "Preview to approve" affordance stands in its place.
		expect(screen.queryByRole('button', { name: /Approve for readers/ })).not.toBeInTheDocument();
		expect(screen.getByText(/Preview to approve/i)).toBeInTheDocument();
		// Previewing unlocks Approve (and routes the preview via the callback).
		await user.click(screen.getByRole('button', { name: /^Preview$/ }));
		expect(onPreview).toHaveBeenCalledWith('brief');
		await user.click(screen.getByRole('button', { name: /Approve for readers/ }));
		const [, reg] = onWriteRegistry.mock.calls[0];
		// Approve writes v2 (Lente note §4.2), over the deck as the export reads it.
		expect(reg.lenses.find((l: { id: string }) => l.id === 'brief').approved).toBe(v2(fm, tagged));
	});

	it('an empty view cannot be approved — no Approve, no preview-gate, an explanation instead', async () => {
		const user = userEvent.setup();
		setup(fm); // slides have NO brief tags → brief is empty
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		expect(screen.queryByRole('button', { name: /Approve for readers/ })).not.toBeInTheDocument();
		expect(screen.queryByText(/Preview to approve/i)).not.toBeInTheDocument();
		expect(screen.getByText(/No slides yet/i)).toBeInTheDocument();
	});

	it('an approved view offers Unapprove; a drifted one requires a fresh preview then Re-approve with the NEW hash', async () => {
		const user = userEvent.setup();
		const approvedFm = `lenses:\n  brief: { label: "Bottom line", base: none, approved: ${JSON.stringify(approvalHash(tagged, parseLensRegistry(fm), 'brief'))} }`;
		// Byte-identical content → approved (matches) → Unapprove offered.
		const { onWriteRegistry: w1 } = setup(approvedFm, { slides: tagged });
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(screen.getByRole('button', { name: 'Unapprove' }));
		expect(w1.mock.calls[0][1].lenses.find((l: { id: string }) => l.id === 'brief').approved).toBeUndefined();

		// Same approval against EDITED content → drift → preview-gated Re-approve writes the fresh hash.
		const drifted = [tagged[0], '<!-- @meta{layout=kpi} -->\n<!-- @meta{lens=brief} -->\n# A different number'];
		const onWriteRegistry = vi.fn();
		render(<LensesPanel source={deckOf(approvedFm, drifted)} slides={drifted} registry={parseLensRegistry(approvedFm)} catalog={catalog} activeLens="full" onPreview={() => {}} onWriteRegistry={onWriteRegistry} onTag={() => {}} onRemoveLens={() => {}} />);
		const rows = screen.getAllByRole('button', { name: /Bottom line/ });
		await user.click(rows[rows.length - 1]);
		expect(within(document.body).getByText(/changed since you approved/i)).toBeInTheDocument();
		await user.click(screen.getAllByRole('button', { name: /^Preview$/ }).at(-1) as HTMLElement);
		await user.click(screen.getByRole('button', { name: 'Re-approve' }));
		const fresh = onWriteRegistry.mock.calls[0][1].lenses.find((l: { id: string }) => l.id === 'brief').approved;
		expect(fresh).toBe(v2(approvedFm, drifted));
		expect(fresh).not.toBe(v2(approvedFm, tagged)); // NOT the stale hash
	});

	it('a view approved under the old rule still reads approved, says so, and Approve again writes v2 (Lente note §4.2)', async () => {
		const user = userEvent.setup();
		const legacyFm = `lenses:\n  brief: { label: "Bottom line", base: none, approved: ${JSON.stringify(approvalHash(tagged, parseLensRegistry(fm), 'brief'))} }`;
		const { onWriteRegistry } = setup(legacyFm, { slides: tagged });
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		expect(screen.getByText(/Approved under the old rule/i)).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Unapprove' })).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Approve again' }));
		expect(onWriteRegistry.mock.calls[0][1].lenses.find((l: { id: string }) => l.id === 'brief').approved).toBe(v2(legacyFm, tagged));
	});

	it('a view approved with v2 carries no old-rule note', async () => {
		const user = userEvent.setup();
		const v2Fm = `lenses:\n  brief: { label: "Bottom line", base: none, approved: ${JSON.stringify(v2(fm, tagged))} }`;
		setup(v2Fm, { slides: tagged });
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		expect(screen.getByRole('button', { name: 'Unapprove' })).toBeInTheDocument();
		expect(screen.queryByText(/Approved under the old rule/i)).not.toBeInTheDocument();
	});

	it('a hidden (staged) view reads truthfully — never "Approved — readable"', async () => {
		const user = userEvent.setup();
		// Approved AND hidden: the reader gate withholds it, so the badge must NOT say readable.
		const hiddenFm = `lenses:\n  brief: { label: "Bottom line", base: none, hidden: true, approved: ${JSON.stringify(approvalHash(tagged, parseLensRegistry('lenses:\n  brief: { label: "Bottom line", base: none, hidden: true }'), 'brief'))} }`;
		setup(hiddenFm, { slides: tagged });
		const row = screen.getByRole('button', { name: /Bottom line/ });
		expect(row).toHaveTextContent(/Staged/i);
		expect(row).not.toHaveTextContent(/readable/i);
		await user.click(row);
		expect(screen.getByText(/staged \(hidden\)/i)).toBeInTheDocument();
	});
});

describe('LensesPanel — composed slides (Lente note §3.4)', () => {
	const PANES = '<!-- @meta{columns} -->\n## Q3 revenue\n\n### Revenue by line\n- Cloud 62%\n\n### Margin\n- 41%';
	const OTHER = '<!-- @meta{columns} -->\n## Churn\n\n### Retention\n- 94%\n\n### Cohorts\n- Q1 best';
	const list = ['<!-- @meta{lens=brief} -->\n# Cover', PANES, OTHER];
	const compose = '[{ title: "Where we landed", panes: ["Q3 revenue › Revenue by line", "Churn › Retention"], at: end }]';
	const fmOf = (approved?: string) => `lenses:\n  brief: { label: "Bottom line", base: none, compose: ${compose}${approved ? `, approved: ${JSON.stringify(approved)}` : ''} }`;

	it('a retitled source reads Broken with the address that failed, and Follow the retitle writes the new address', async () => {
		const user = userEvent.setup();
		const fm = fmOf(v2(fmOf(), list));
		const onWriteRegistry = vi.fn();
		const props = { slides: list, registry: parseLensRegistry(fm), catalog, activeLens: 'full', onPreview: () => {}, onWriteRegistry, onTag: () => {}, onRemoveLens: () => {} };
		const { rerender } = render(<LensesPanel source={deckOf(fm, list)} {...props} />);
		expect(screen.getByRole('button', { name: /Bottom line/ })).toHaveTextContent(/Approved/);
		// The author retitles the source slide: the same panel, so the same Doc follows the slide by id.
		const retitled = [list[0], PANES.replace('## Q3 revenue', '## Third-quarter revenue'), OTHER];
		rerender(<LensesPanel source={deckOf(fm, retitled)} {...props} slides={retitled} />);
		const row = screen.getByRole('button', { name: /Bottom line/ });
		expect(row).toHaveTextContent(/Broken/);
		await user.click(row);
		expect(screen.getByText(/Makes 1 slide for readers/)).toBeInTheDocument();
		expect(screen.getByText('Where we landed')).toBeInTheDocument();
		expect(screen.getByText(/"Q3 revenue › Revenue by line" names no pane/)).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Follow the retitle' }));
		const written = onWriteRegistry.mock.calls[0][1].lenses.find((l: { id: string }) => l.id === 'brief');
		expect(written.compose).toContain('"Third-quarter revenue › Revenue by line"');
		expect(written.approved).toBe(fm.match(/approved: "([^"]+)"/)?.[1]); // the approval is not rewritten: it re-approves after a preview
	});

	it('Preview on a view that composes hands the shell the reader file, composed slide included (§4.3)', async () => {
		const user = userEvent.setup();
		const onPreviewFile = vi.fn();
		const fm = fmOf();
		setup(fm, { slides: list, source: deckOf(fm, list), onPreviewFile });
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(screen.getByRole('button', { name: /^Preview$/ }));
		expect(onPreviewFile).toHaveBeenCalledTimes(1);
		const file = onPreviewFile.mock.calls[0][0];
		expect(file).toMatchObject({ lensId: 'brief', label: 'Bottom line' });
		expect(file.text).toMatch(/## Where we landed\n\n### Revenue by line\n- Cloud 62%\n\n### Retention\n- 94%/);
		// Failing arm: a view that composes nothing opens no file; the editor's own preview is enough.
		onPreviewFile.mockClear();
		const plainFm = 'lenses:\n  brief: { label: "Bottom line", base: none }';
		setup(plainFm, { slides: list, source: deckOf(plainFm, list), onPreviewFile });
		const rows = screen.getAllByRole('button', { name: /Bottom line/ });
		await user.click(rows[rows.length - 1]);
		await user.click(screen.getAllByRole('button', { name: /^Preview$/ }).at(-1) as HTMLElement);
		expect(onPreviewFile).not.toHaveBeenCalled();
	});

	it('failing arm: a panel opened on the retitled deck has nothing to follow, so it offers no follow', async () => {
		const user = userEvent.setup();
		const fm = fmOf(v2(fmOf(), list));
		const retitled = [list[0], PANES.replace('## Q3 revenue', '## Third-quarter revenue'), OTHER];
		setup(fm, { slides: retitled, source: deckOf(fm, retitled) });
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		expect(screen.getByText(/names no pane/)).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Follow the retitle' })).not.toBeInTheDocument();
	});
});

describe('LensesPanel — remove', () => {
	it('Remove routes through the tag-stripping handler (not a bare registry write)', async () => {
		const user = userEvent.setup();
		const { onRemoveLens, onWriteRegistry } = setup('lenses:\n  brief: { label: "Bottom line", base: none }');
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(screen.getByRole('button', { name: 'Remove' }));
		expect(onRemoveLens).toHaveBeenCalledTimes(1);
		expect(onRemoveLens.mock.calls[0][0]).toMatchObject({ id: 'brief' }); // gets the full lens (id + base)
		expect(onWriteRegistry).not.toHaveBeenCalled(); // removal is NOT a plain registry edit
	});
});

describe('LensesPanel — the landing view (`lens-default:`)', () => {
	// The deck-level lever: where readers START. One winner per deck, so it is one select above the
	// list, not a toggle repeated down every row. The interesting logic is the honest note — the
	// landing lever fails SOFT, so an author who picks an unapproved view must be told that readers
	// land on Full until they approve it, rather than left guessing why nothing changed.
	// See 2026-08-25-lens-view-defaults-and-depth.md §3.
	const tagged = ['<!-- @meta{layout=title} -->\n# Cover', '<!-- @meta{layout=kpi} -->\n<!-- @meta{lens=brief} -->\n# The number'];
	const bare = 'lenses:\n  brief: { label: "Bottom line", base: none }';
	const approvedFm = (head = '') => `${head}lenses:\n  brief: { label: "Bottom line", base: none, approved: ${JSON.stringify(approvalHash(tagged, parseLensRegistry(bare), 'brief'))} }`;
	// shadcn/radix SelectTrigger exposes role="combobox" with its aria-label (the PaletteControls pattern).
	const control = () => screen.getByRole('combobox', { name: /view readers land on/i });

	it('is absent until the deck has a reader view — there is nothing to land on but the full deck', () => {
		setup('', { slides: tagged });
		expect(screen.queryByRole('combobox', { name: /view readers land on/i })).not.toBeInTheDocument();
	});

	it('reads "Full deck" with no default set, and says readers can still switch', () => {
		setup(bare, { slides: tagged });
		expect(control()).toHaveTextContent('Full deck');
		expect(screen.getByText(/opens on the whole deck/i)).toBeInTheDocument();
	});

	it('reads the deck default when that view is approved', () => {
		setup(approvedFm('lens-default: brief\n'), { slides: tagged });
		expect(control()).toHaveTextContent('Bottom line');
		expect(screen.getByText(/Present opens on Bottom line/i)).toBeInTheDocument();
	});

	it('keeps an UNAPPROVED choice selected but says readers land on Full until it is approved', () => {
		// The author's intent is durable — they are usually about to approve it — so the control does not
		// silently snap back to Full. It states the consequence instead.
		setup(`lens-default: brief\n${bare}`, { slides: tagged });
		expect(control()).toHaveTextContent('Bottom line');
		expect(screen.getByText(/isn’t approved yet, so readers land on Full deck/i)).toBeInTheDocument();
	});

	it('a DRIFTED view says the deck CHANGED — not that it was never approved', () => {
		// Approved against different slides → the hash no longer matches → readers land on Full. The
		// author's fix is "re-approve", which is a different action from "approve", so the copy differs.
		const drifted = `lens-default: brief\nlenses:\n  brief: { label: "Bottom line", base: none, approved: "sha256:stale" }`;
		setup(drifted, { slides: tagged });
		expect(screen.getByText(/changed since you approved it, so readers land on Full deck/i)).toBeInTheDocument();
	});
});

describe('LensesPanel — the landing note names the REAL reason', () => {
	// A landing view can miss for four different reasons, and "not approved yet" is only one of them.
	// Each state gets its own sentence, because an author told the wrong reason goes looking in the
	// wrong place — and the stale-id case would otherwise leave the select rendering nothing at all.
	const tagged = ['<!-- @meta{layout=title} -->\n# Cover', '<!-- @meta{layout=kpi} -->\n<!-- @meta{lens=brief} -->\n# The number'];

	it('a STAGED (hidden) landing view says it is staged, not unapproved', () => {
		const hidden = 'lens-default: brief\nlenses:\n  brief: { label: "Bottom line", base: none, hidden: true }';
		setup(hidden, { slides: tagged });
		expect(screen.getByText(/Bottom line is staged, so readers are never offered it/i)).toBeInTheDocument();
	});

	it('an EMPTY landing view says it has no slides yet', () => {
		setup('lens-default: brief\nlenses:\n  brief: { label: "Bottom line", base: none }', { slides: ['<!-- @meta{layout=title} -->\n# Cover'] });
		expect(screen.getByText(/Bottom line has no slides yet/i)).toBeInTheDocument();
	});

	it('a landing view left behind by a rename is normalized away before the panel sees it', () => {
		// The library resolves a dangling `lens-default:` to `full` at parse (registry.ts), which is why
		// the panel carries no "that view no longer exists" branch — it would be unreachable copy.
		setup('lens-default: exec\nlenses:\n  brief: { label: "Bottom line", base: none }', { slides: tagged });
		expect(screen.getByRole('combobox', { name: /view readers land on/i })).toHaveTextContent('Full deck');
		expect(screen.getByText(/opens on the whole deck/i)).toBeInTheDocument();
	});
});

describe('LensesPanel — the depth model (rungs, cuts, and the ladder)', () => {
	// The panel is where an author meets `kind`. Two things have to reach them: WHICH kind a view is
	// (a rung's containment is enforced, a cut's is not), and WHEN a rung stops containing the rung
	// below it — because that is a broken invariant they, not a reader, have to fix.
	// See 2026-08-25-lens-view-defaults-and-depth.md §4.

	// Slide 1 (kpi) is in brief AND evidence; slide 3 (closing) is in brief only — so brief escapes
	// evidence by one slide, and the ladder is broken exactly once.
	const broken = [
		'<!-- @meta{layout=title} -->\n# Cover',
		'<!-- @meta{layout=kpi} -->\n<!-- @meta{lens=brief} -->\n# The number',
		'<!-- @meta{layout=quote} -->\n# A voice',
		'<!-- @meta{layout=closing} -->\n<!-- @meta{lens=brief -evidence} -->\n# The ask',
	];
	const sound = broken.map((s) => s.replace(' -evidence', ''));
	const LADDER = 'lenses:\n  brief: { label: "Bottom line", base: none, kind: rung }\n  evidence: { label: "The evidence", base: all, kind: rung }';

	async function open(name: RegExp, fm: string, slides: string[]) {
		const user = userEvent.setup();
		setup(fm, { slides });
		await user.click(screen.getByRole('button', { name }));
	}

	it('names a rung by its altitude in the ladder', async () => {
		await open(/Bottom line/, LADDER, sound);
		expect(screen.getByText(/Rung 1 in the depth ladder \(Bottom line → The evidence → Full deck\) — the shallowest altitude/i)).toBeInTheDocument();
	});

	it('tells a middle rung what it sits on', async () => {
		await open(/The evidence/, LADDER, sound);
		expect(screen.getByText(/Rung 2 in the depth ladder \(Bottom line → The evidence → Full deck\) — it shows everything in Bottom line, plus more/i)).toBeInTheDocument();
	});

	it('says plainly that a cut has no altitude above it', async () => {
		await open(/The story/, 'lenses:\n  story: { label: "The story", base: none }', sound);
		expect(screen.getByText(/a standalone slice, not part of the deck’s depth ladder/i)).toBeInTheDocument();
	});

	it('is silent about the ladder when every rung contains the one below it', async () => {
		await open(/Bottom line/, LADDER, sound);
		expect(screen.queryByText(/missing from the rung above/i)).not.toBeInTheDocument();
		expect(screen.queryByText('Ladder')).not.toBeInTheDocument();
	});

	it('marks the row and names the escaping slide BY TITLE when a rung stops nesting', async () => {
		await open(/Bottom line/, LADDER, broken);
		// The row marker is visible without expanding — an author who never opens the view still sees it.
		expect(screen.getByText('Ladder')).toBeInTheDocument();
		expect(screen.getByText(/1 slide here is missing from the rung above/i)).toBeInTheDocument();
		expect(screen.getByText(/Add it to the deeper view, or drop it from this one/i)).toBeInTheDocument();
		const finding = screen.getByText(/missing from the rung above/i).closest('div');
		expect(within(finding as HTMLElement).getByText('The ask')).toBeInTheDocument();
	});

	it('attributes the finding to the LOWER rung — the evidence row stays clean', async () => {
		await open(/The evidence/, LADDER, broken);
		expect(screen.queryByText(/missing from the rung above/i)).not.toBeInTheDocument();
	});

	it('says nothing at all when the same membership is carried by CUTS', async () => {
		// Identical slides, `kind` dropped: a cut promises no containment, so there is nothing to report.
		await open(/Bottom line/, 'lenses:\n  brief: { label: "Bottom line", base: none }\n  evidence: { label: "The evidence", base: all }', broken);
		expect(screen.queryByText('Ladder')).not.toBeInTheDocument();
		expect(screen.queryByText(/missing from the rung above/i)).not.toBeInTheDocument();
	});

	it('labels each archetype in the add menu as a rung or a cut', async () => {
		const user = userEvent.setup();
		setup('', { slides: sound });
		await user.click(screen.getByRole('button', { name: /Add a reader view/ }));
		const bottomLine = screen.getByRole('button', { name: /Bottom line/ });
		expect(within(bottomLine).getByText(/· rung/)).toBeInTheDocument();
		expect(within(screen.getByRole('button', { name: /The story/ })).getByText(/· cut/)).toBeInTheDocument();
	});

	it('writes `kind: rung` into the registry when a rung archetype is added', async () => {
		const user = userEvent.setup();
		const { onWriteRegistry } = setup('', { slides: sound });
		await user.click(screen.getByRole('button', { name: /Add a reader view/ }));
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		const [, reg] = onWriteRegistry.mock.calls[0];
		expect(reg.lenses.find((l: { id: string }) => l.id === 'brief').kind).toBe('rung');
	});

	it('adds a cut archetype WITHOUT a kind — absent means cut, and nothing writes it', async () => {
		const user = userEvent.setup();
		const { onWriteRegistry } = setup('', { slides: sound });
		await user.click(screen.getByRole('button', { name: /Add a reader view/ }));
		await user.click(screen.getByRole('button', { name: /The story/ }));
		const [, reg] = onWriteRegistry.mock.calls[0];
		expect(reg.lenses.find((l: { id: string }) => l.id === 'story').kind).toBeUndefined();
	});
});
