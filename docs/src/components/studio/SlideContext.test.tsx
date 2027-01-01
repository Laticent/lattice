import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAuthoring } from '@/playground/authoring-door.js';
import type { UnitId } from '../../lib/fuoco/outline';
import { getClassTokens } from '../../lib/slide-directives';
import { connectOpenRouter, generateDescription, useMastroStatus } from './mastro';
import { SlideContextBody } from './SlideContext';
import { listComments } from './slide-comments';
import { dropWords, waitingWords } from './waiting-words';

// The module under test reads the lint core synchronously; in the app, its loader awaits this first.
beforeAll(() => loadAuthoring());


// The Mastro module is a network/model boundary — mock it so the confirm-gate +
// Connect tests drive state deterministically. `useMastroStatus` defaults to a
// cloud-connected model (so the Generate button shows); a test flips it to offline.
vi.mock('./mastro', () => ({
	generateDescription: vi.fn(),
	connectOpenRouter: vi.fn(() => Promise.resolve()),
	useMastroStatus: vi.fn(() => ({ openRouterReady: true })),
}));
const mockGenerate = vi.mocked(generateDescription);
const mockConnect = vi.mocked(connectOpenRouter);
const mockStatus = vi.mocked(useMastroStatus);

beforeEach(() => {
	mockStatus.mockReturnValue({ openRouterReady: true } as ReturnType<typeof useMastroStatus>);
	mockConnect.mockClear();
});

const lintVocab = {
	universalGroups: {
		mood: ['dark'],
		decoration: ['no-treatment', 'tint-corner at-tl', 'mark-orbit', 'tint-vignette', 'tint-edge at-right', 'mark-threads'],
		typography: ['with-period', 'no-period', 'scale-l', 'scale-xl', 'scale-2xl'],
		chrome: ['silent', 'no-header', 'no-footer', 'no-pagination', 'no-progress'],
		state: ['wip', 'draft', 'confidential'],
		tone: ['tone-pass', 'tone-warn', 'tone-fail', 'tone-skip'],
	},
	exclusiveAxes: {
		tone: ['tone-pass', 'tone-warn', 'tone-fail', 'tone-skip'],
		scale: ['scale-l', 'scale-xl', 'scale-2xl'],
		period: ['with-period', 'no-period'],
	},
	semiUniversalVariants: ['compact', 'accent'],
	finishNames: ['atrium', 'meridian'],
	stampShapes: { boardroom: ['tab', 'notch', 'bracket', 'seal', 'pill'], range: ['ribbon', 'dot'] },
	statusShapes: ['tone-stripe', 'tone-edge', 'tone-glow'],
};
const catalog = [{ name: 'kpi', effectiveVariants: ['compact', 'accent'] }];

function setup(chunk: string, source = chunk, savedFinishNames: string[] = [], query = '') {
	const onMutate = vi.fn();
	const savedFinish = savedFinishNames.map((n) => ({ id: n, name: n, label: n.charAt(0).toUpperCase() + n.slice(1) }));
	render(
		<SlideContextBody open chunk={chunk} source={source} slideNumber={1} lintVocab={lintVocab} catalog={catalog} savedFinish={savedFinish} onMutate={onMutate} view="group" tier="advanced" onTierChange={vi.fn()} query={query} />,
	);
	// Apply the captured transform to the chunk to see the resulting tokens.
	const applied = () => getClassTokens(onMutate.mock.calls.at(-1)?.[0](chunk));
	// The resulting SOURCE after applying the last captured transform.
	const sourceOut = () => onMutate.mock.calls.at(-1)?.[0](chunk) as string;
	return { onMutate, applied, sourceOut };
}

// Controls live under Look / Notes / Chrome / Marks / Accent / Motion / Comments, in
// reach order. Switch to the section that owns a control before interacting with it.
// (Status + Decoration merged into Marks on 2026-08-18: both stamp something on top of
// the slide's content, and the section separates them by whether the mark carries meaning.)
//
// TWO ROUTES, because the strip has two: the first two sections are shortcut pills, the
// rest are in the chevron's menu. The helper takes whichever exists, which is what a
// person does — and keeps every call site below written as a section NAME rather than as
// a route that would have to change if the shortcut count ever does.
// ASYNC, and it has to be: the chevron is a Radix DropdownMenu, which opens on a real
// pointer sequence. `fireEvent.click` never opens it — `userEvent` is the idiom the Select
// helpers below already use here for the same reason.
const goTab = async (name: string) => {
	const user = userEvent.setup();
	const pill = screen.queryByRole('tab', { name });
	if (pill) {
		await user.click(pill);
		return;
	}
	await user.click(screen.getByRole('button', { name: /all sections/ }));
	await user.click(await screen.findByRole('menuitem', { name }));
};

// The finish/brand-bar/stamp/tone pickers are shadcn (Radix) Selects now — a
// combobox trigger + a portal listbox — so drive them the way a user does:
// open the trigger, then click the option by its visible label. (jsdom polyfills
// for pointer capture / scrollIntoView live in vitest.setup.ts.)
async function pickOption(comboName: RegExp, optionName: RegExp | string) {
	const user = userEvent.setup();
	await user.click(screen.getByRole('combobox', { name: comboName }));
	await user.click(await screen.findByRole('option', { name: optionName }));
}
// Read which option a Select currently shows as selected (replaces reading a
// native <select>.value): open it and return the checked option's text.
async function selectedOptionText(comboName: RegExp): Promise<string> {
	const user = userEvent.setup();
	await user.click(screen.getByRole('combobox', { name: comboName }));
	const text = (await screen.findByRole('option', { selected: true })).textContent ?? '';
	// Close it again. Radix renders the open listbox in a portal and makes the rest of the
	// panel inert, so leaving one open hides every OTHER combobox from the next query — a
	// caller reading two axes in a row would fail on the second for the wrong reason.
	await user.keyboard('{Escape}');
	return text;
}

describe('SlideContextBody controls', () => {
	beforeEach(() => localStorage.clear());

	it('shows a Comments tab only with a deckId, and adds a comment for the slide', async () => {
		const onMutate = vi.fn();
		render(
			<SlideContextBody open deckId="d1" chunk="<!-- @meta{layout=kpi} -->\n\n# Hi" source="<!-- @meta{layout=kpi} -->\n\n# Hi" slideNumber={3} lintVocab={lintVocab} catalog={catalog} onMutate={onMutate} view="group" tier="advanced" onTierChange={vi.fn()} query="" />,
		);
		await goTab('Comments');
		fireEvent.change(screen.getByRole('textbox', { name: 'New comment for this slide' }), { target: { value: 'Check this figure.' } });
		fireEvent.click(screen.getByRole('button', { name: /add comment/i }));
		const stored = listComments('d1');
		expect(stored).toHaveLength(1);
		expect(stored[0]).toMatchObject({ slide: 3, body: 'Check this figure.', resolved: false });
		// Comments never touch the deck source.
		expect(onMutate).not.toHaveBeenCalled();
	});

	it('has no Comments tab without a deckId', () => {
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi'); // setup passes no deckId
		expect(screen.queryByRole('tab', { name: 'Comments' })).toBeNull();
	});

	it('sets the slide canvas to dark', () => {
		const { onMutate, applied } = setup('<!-- @meta{layout=kpi} -->\n\n# Hi');
		fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
		expect(onMutate).toHaveBeenCalled();
		expect(applied()).toContain('dark');
	});

	it('pins the slide canvas to LIGHT even inside a dark deck', () => {
		const { applied } = setup('<!-- @meta{layout=kpi} -->\n\n# Hi', '---\ncolor-mode: dark\n---\n\n<!-- @meta{layout=kpi} -->\n\n# Hi');
		fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
		expect(applied()).toContain('light');
		expect(applied()).not.toContain('dark');
	});

	it('sets a type scale via the segmented control', () => {
		const { applied } = setup('<!-- @meta{layout=kpi} -->\n\n# Hi');
		fireEvent.click(screen.getByRole('radio', { name: 'XL' }));
		expect(applied()).toEqual(['kpi', 'scale-xl']);
	});

	it('single-selects a tone (and swaps, not stacks)', async () => {
		const { applied } = setup('<!-- @meta{layout=kpi, class=tone-warn} -->\n\n# Hi');
		await goTab('Marks');
		fireEvent.click(screen.getByRole('radio', { name: 'Fail' }));
		const toks = applied();
		expect(toks).toContain('tone-fail');
		expect(toks).not.toContain('tone-warn');
	});

	it('sets a per-slide spectrum style from the Accent tab', async () => {
		const { applied } = setup('<!-- @meta{layout=kpi} -->\n\n# Hi');
		await goTab('Accent');
		await pickOption(/^spectrum style$/i, 'None');
		expect(applied()).toContain('no-spectrum');
	});

	// The head option is worded "Auto", never "Inherit" — `inherit` is a CSS keyword,
	// not a word an author should have to know (#1293). It names what Auto RESOLVES to,
	// so the deck's value is readable without opening the deck Inspector.
	it('reads the spectrum style as Auto, naming the deck `spectrum:` value it resolves to', async () => {
		const src = '---\nspectrum: solid\n---\n\n<!-- @meta{layout=kpi} -->\n\n# Hi';
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi', src);
		await goTab('Accent');
		const label = await selectedOptionText(/^spectrum style$/i);
		expect(label).toMatch(/^Auto — Solid accent$/);
		expect(label).not.toMatch(/inherit/i);
	});

	// Four catalogs (heading rule, headline alignment, card rail, motion speed) carry a
	// value that is ITSELF labeled "Auto", which would render "Auto — Auto". That used to
	// collapse to a bare "Auto" — but then some heads carried their resolved value and
	// some didn't, for a reason no reader could see. Each of those four now supplies an
	// `autoLabel` naming what its auto LANDS ON, so every head reads one shape.
	it('resolves the head past a value that is itself "Auto", instead of collapsing to a bare word', async () => {
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi');
		await goTab('Accent');
		// `rule`'s auto entry is labeled "Auto" and carries autoLabel 'masthead default'.
		expect(await selectedOptionText(/heading rule/i)).toBe('Auto — Hairline');
	});

	// The whole point of the rework: NO head is a bare "Auto" any more. A reader can tell
	// what a slide will get without opening the deck Inspector, on every axis alike.
	it('every Accent head carries what it resolves to', async () => {
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi');
		await goTab('Accent');
		for (const axis of [/^spectrum style$/i, /^spectrum edge$/i, /^spectrum weight$/i, /^trim spectrum$/i, /heading rule/i, /eyebrow/i, /headline alignment/i]) {
			const label = await selectedOptionText(axis);
			expect(label, `${axis} head`).toMatch(/^Auto — .+/);
		}
	});

	// The slide half of the one list shape (`inheritGroups`): every picker leads with one
	// `Auto — <what this slide inherits>` head and never lists that value again beside it.
	// Two slides between them reach every tab: a photo slide (Image) and a stamped, toned
	// chart in a deck with a finish (Look's finish rows, Marks, Accent, Motion).
	it('every slide picker leads with one `Auto — <inherited>` head and never repeats it', async () => {
		const user = userEvent.setup();
		const seen: string[] = [];
		const walk = async () => {
			for (const tab of ['Look', 'Image', 'Chrome', 'Marks', 'Accent', 'Motion']) {
				try {
					await goTab(tab);
				} catch {
					continue; // this slide has no such tab
				}
				for (const box of screen.queryAllByRole('combobox')) {
					const name = box.getAttribute('aria-label') ?? '';
					if (seen.includes(name)) continue;
					seen.push(name);
					await user.click(box);
					const labels = (await screen.findAllByRole('option')).map((o) => (o.textContent ?? '').trim());
					expect(labels[0], `${name}: the first row`).toMatch(/^Auto — \S/);
					expect(labels.filter((l) => /^Auto\b/.test(l)), `${name}: one Auto row`).toHaveLength(1);
					expect(labels.slice(1), `${name}: the inherited value listed again`).not.toContain(labels[0].replace(/^Auto — /, ''));
					await user.keyboard('{Escape}');
				}
			}
		};
		const deck = '---\nfinish: atrium\nmotion: on\n---\n\n';
		setup('<!-- @meta{layout=image, class=full-bleed} -->\n\n# Hi', `${deck}<!-- @meta{layout=image, class=full-bleed} -->\n\n# Hi`);
		await walk();
		cleanup();
		setup('<!-- @meta{layout=bar, class=confidential tone-pass} -->\n\n# Hi', `${deck}<!-- @meta{layout=bar, class=confidential tone-pass} -->\n\n# Hi`);
		await walk();
		expect(seen.length).toBeGreaterThanOrEqual(15);
	}, 60_000);

	it('overrides the stamp SHAPE from the Stamp style picker', async () => {
		const { applied } = setup('<!-- @meta{layout=kpi, class=confidential} -->\n\n# Hi');
		await goTab('Marks');
		await pickOption(/stamp style/i, 'Seal');
		expect(applied()).toContain('stamp-shape-seal');
	});

	it('picking the inherited/default stamp head clears the per-slide shape', async () => {
		const { applied } = setup('<!-- @meta{layout=kpi, class=confidential stamp-shape-notch} -->\n\n# Hi');
		await goTab('Marks');
		await pickOption(/stamp style/i, 'Auto — Tab');
		expect(applied().some((t) => t.startsWith('stamp-shape-'))).toBe(false);
	});

	it('sets the tone SHAPE without disturbing the semantic tone', async () => {
		const { applied } = setup('<!-- @meta{layout=kpi, class=tone-pass} -->\n\n# Hi');
		await goTab('Marks');
		await pickOption(/tone style/i, 'Edge');
		const toks = applied();
		expect(toks).toContain('tone-pass'); // semantic tone untouched
		expect(toks).toContain('tone-edge');
	});

	it('reads the stamp shape as Auto, naming the deck `stamp-shape:` value it resolves to', async () => {
		const src = '---\nstamp-shape: seal\n---\n\n<!-- @meta{layout=kpi, class=confidential} -->\n\n# Hi';
		setup('<!-- @meta{layout=kpi, class=confidential} -->\n\n# Hi', src);
		await goTab('Marks');
		const label = await selectedOptionText(/stamp style/i);
		expect(label).toMatch(/^Auto — Seal$/);
		expect(label).not.toMatch(/inherit/i);
	});

	it('toggles the silent chrome switch', async () => {
		const { applied } = setup('<!-- @meta{layout=kpi} -->\n\n# Hi');
		await goTab('Chrome');
		fireEvent.click(screen.getByRole('switch', { name: /silent/i }));
		expect(applied()).toContain('silent');
	});

	it('toggles the section rail off (no-progress), independent of silent', async () => {
		const { applied } = setup('<!-- @meta{layout=kpi} -->\n\n# Hi');
		await goTab('Chrome');
		fireEvent.click(screen.getByRole('switch', { name: /hide section rail/i }));
		expect(applied()).toContain('no-progress');
	});

	it('a switch row reads the deck class, and turning it back on writes with-X (the switch precedence)', async () => {
		const deck = '---\nclass: no-progress\n---\n\n<!-- @meta{layout=kpi} -->\n\n# Hi';
		const { applied } = setup('<!-- @meta{layout=kpi} -->\n\n# Hi', deck);
		await goTab('Chrome');
		const rail = screen.getByRole('switch', { name: /hide section rail/i });
		expect(rail.getAttribute('aria-checked')).toBe('true');
		fireEvent.click(rail);
		expect(applied()).toContain('with-progress');
		expect(applied()).not.toContain('no-progress');
	});

	it('on a silent slide each band row shows hidden, and bringing one back writes with-X', async () => {
		const { applied } = setup('<!-- @meta{layout=kpi, class=silent} -->\n\n# Hi');
		await goTab('Chrome');
		const pag = screen.getByRole('switch', { name: /hide pagination/i });
		expect(pag.getAttribute('aria-checked')).toBe('true');
		fireEvent.click(pag);
		expect(applied()).toEqual(expect.arrayContaining(['silent', 'with-pagination']));
	});

	it('the page-number row follows the engine: a title slide and a paginate: false deck show none', async () => {
		const { applied } = setup('<!-- @meta{layout=title} -->\n\n# Hi');
		await goTab('Chrome');
		const pag = screen.getByRole('switch', { name: /hide pagination/i });
		expect(pag.getAttribute('aria-checked')).toBe('true');
		fireEvent.click(pag);
		expect(applied()).toContain('with-pagination');
	});

	it('reads a deck-wide paginate: false as hidden on a plain slide', async () => {
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi', '---\npagination: false\n---\n\n<!-- @meta{layout=kpi} -->\n\n# Hi');
		await goTab('Chrome');
		expect(screen.getByRole('switch', { name: /hide pagination/i }).getAttribute('aria-checked')).toBe('true');
	});

	it('sets a per-slide finish from the picker', async () => {
		const { applied } = setup('<!-- @meta{layout=kpi} -->\n\n# Hi');
		await pickOption(/finish/i, 'Meridian');
		expect(applied()).toContain('finish-meridian');
	});

	it('writes a SAVED finish as bare finish-<name>, not a double prefix', async () => {
		const { applied } = setup('<!-- @meta{layout=kpi} -->\n\n# Hi', '<!-- @meta{layout=kpi} -->\n\n# Hi', ['velvet']);
		await pickOption(/finish/i, 'Velvet');
		const toks = applied();
		expect(toks).toContain('finish-velvet');
		expect(toks).not.toContain('finish-finish-velvet');
	});

	it('applies a decoration tint phrase (token + placement together)', async () => {
		const { applied } = setup('<!-- @meta{layout=kpi} -->\n\n# Hi');
		await goTab('Marks');
		fireEvent.click(screen.getByRole('radio', { name: 'Edge' }));
		const toks = applied();
		expect(toks).toContain('tint-edge');
		expect(toks).toContain('at-right');
	});

	// The pane's HEADER draws the reset (2026-11-15-one-side-pane.md §3d); the body reports whether this visit
	// changed the slide and how to undo it, through `onResetChange`. `lastReset` reads its latest report.
	const lastReset = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1)?.[0] as { dirty: boolean; reset: () => void } | null;

	it('Reset is disabled until an edit lands, then reverts to the original slide', () => {
		const orig = '<!-- @meta{layout=kpi} -->\n\n# Hi';
		const edited = '<!-- @meta{layout=kpi, class=dark scale-xl} -->\n\n# Hi';
		const onMutate = vi.fn();
		const onResetChange = vi.fn();
		const { rerender } = render(
			<SlideContextBody open chunk={orig} source={orig} slideNumber={1} lintVocab={lintVocab} catalog={catalog} onMutate={onMutate} view="group" tier="advanced" onTierChange={vi.fn()} query="" onResetChange={onResetChange} />,
		);
		expect(lastReset(onResetChange)?.dirty).toBe(false);
		// Simulate an edit landing (the source changed under the drawer).
		rerender(
			<SlideContextBody open chunk={edited} source={edited} slideNumber={1} lintVocab={lintVocab} catalog={catalog} onMutate={onMutate} view="group" tier="advanced" onTierChange={vi.fn()} query="" onResetChange={onResetChange} />,
		);
		expect(lastReset(onResetChange)?.dirty).toBe(true);
		act(() => lastReset(onResetChange)?.reset());
		// The reset transform restores the ORIGINAL chunk verbatim, ignoring current content.
		expect(onMutate.mock.calls.at(-1)?.[0]('whatever')).toBe(orig);
	});

	// On a cold open the panel's code arrives after it was opened, and the loading shell recorded
	// the slide at the moment of opening (panel-shells.tsx). An edit made while the shell was up
	// must still be undone by Reset, so the panel starts from the shell's baseline, not from the
	// slide as it is when the code lands. engineering/decisions/2026-09-26-studio-panel-lazy-loading.md
	it("Reset reverts to the slide as it was when the panel opened, even when its code arrived after an edit", () => {
		const orig = '<!-- @meta{layout=kpi} -->\n\n# Hi';
		const editedWhileLoading = '<!-- @meta{layout=kpi, class=dark} -->\n\n# Hi';
		const baselineRef = { current: { slide: 1, chunk: orig } };
		const onMutate = vi.fn();
		const onResetChange = vi.fn();
		render(
			<SlideContextBody open chunk={editedWhileLoading} source={editedWhileLoading} slideNumber={1} lintVocab={lintVocab} catalog={catalog} onMutate={onMutate} view="group" tier="advanced" onTierChange={vi.fn()} query="" baselineRef={baselineRef} onResetChange={onResetChange} />,
		);
		expect(lastReset(onResetChange)?.dirty).toBe(true);
		act(() => lastReset(onResetChange)?.reset());
		expect(onMutate.mock.calls.at(-1)?.[0]('whatever')).toBe(orig);
		// Taken over once: a later open cannot reuse it.
		expect(baselineRef.current).toBeNull();
	});

	it('ignores a recorded baseline for a different slide', () => {
		const chunk = '<!-- @meta{layout=kpi} -->\n\n# Hi';
		const baselineRef = { current: { slide: 4, chunk: '# Another slide' } };
		const onResetChange = vi.fn();
		render(
			<SlideContextBody open chunk={chunk} source={chunk} slideNumber={1} lintVocab={lintVocab} catalog={catalog} onMutate={vi.fn()} view="group" tier="advanced" onTierChange={vi.fn()} query="" baselineRef={baselineRef} onResetChange={onResetChange} />,
		);
		expect(lastReset(onResetChange)?.dirty).toBe(false);
	});

	it('shows the emitted @meta record, typed, for a slide written either way', () => {
		setup('<!-- @meta{layout=kpi, class=dark} -->\n\n# Hi');
		// The panel shows the record the Studio writes, which is the short form (FFM §2.3), whichever form the slide holds.
		expect(screen.getByText(/^kpi, class=dark$/)).toBeTruthy();
	});

	it('goes read-only on a non-editable class shape', () => {
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi\n\n<!-- @meta{layout=title} -->'); // two records set the class: the editor leaves it to the markdown
		expect(screen.getByText(/hand-authored/i)).toBeTruthy();
		expect(screen.queryByRole('radio', { name: 'Auto' })).toBeNull();
	});

	it('editable slide defaults to the Look tab; Notes is behind a tab', () => {
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi');
		// Look controls are visible immediately (default tab); the note is NOT (its own tab).
		expect(screen.getByRole('radio', { name: 'Auto' })).toBeTruthy();
		expect(screen.queryByRole('textbox', { name: 'Speaker notes for this slide' })).toBeNull();
		// The tab bar offers the applicable sections.
		expect(screen.getByRole('tab', { name: 'Look' })).toBeTruthy();
		expect(screen.getByRole('tab', { name: 'Asides' })).toBeTruthy();
	});

	it('a non-editable slide collapses to the note only (no look/status/chrome tabs)', () => {
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi\n\n<!-- @meta{layout=title} -->'); // two records set the class: the editor leaves it to the markdown
		// No tab bar (single Notes panel); the note + reason show directly.
		expect(screen.queryByRole('tab', { name: 'Look' })).toBeNull();
		expect(screen.queryByRole('tab', { name: 'Chrome' })).toBeNull();
		expect(screen.getByRole('textbox', { name: 'Speaker notes for this slide' })).toBeTruthy();
	});

	it('each tab explains itself — a tab intro plus per-control help text', async () => {
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi');
		// Look tab (default): the group intro + a field-level description are both present.
		expect(screen.getByText(/how this one slide looks/i)).toBeTruthy();
		expect(screen.getByText(/light or dark, for this slide alone/i)).toBeTruthy();
		// Switching tabs swaps in that tab's own intro.
		await goTab('Chrome');
		expect(screen.getByText(/the slide's furniture/i)).toBeTruthy();
		expect(screen.getByText(/section-progress dots/i)).toBeTruthy();
		// The row descriptions are CLAUSES now; the long explanation moved behind a ⓘ,
		// which is a real button so it can be reached by tap and keyboard, not just hover.
		expect(screen.getByRole('button', { name: 'More about Hide rail' })).toBeTruthy();
	});

	it('authors alt text as an @alt note under the Notes tab', async () => {
		const { sourceOut } = setup('<!-- @meta{layout=kpi} -->\n\n# Q3');
		await goTab('Asides');
		const box = screen.getByRole('textbox', { name: 'Alt text for this slide' });
		fireEvent.change(box, { target: { value: 'A bar chart, revenue up 40%.' } });
		fireEvent.blur(box);
		const out = sourceOut();
		expect(out).toContain('<!-- @alt{A bar chart, revenue up 40%.} -->');
		// It must NOT become the speaker note.
		expect(out).not.toMatch(/@note\{.*bar chart/);
	});

	it('authors a read-as line as an @say note under the Notes tab', async () => {
		const { sourceOut } = setup('<!-- @meta{layout=kpi} -->\n\n# Q3');
		await goTab('Asides');
		const box = screen.getByRole('textbox', { name: 'Say (voice and captions) for this slide' });
		fireEvent.change(box, { target: { value: 'Revenue grew forty percent across three quarters.' } });
		fireEvent.blur(box);
		const out = sourceOut();
		expect(out).toContain('<!-- @say{Revenue grew forty percent across three quarters.} -->');
	});

	it('the note field says the note is PRIVATE — never read aloud, never in the caption track', async () => {
		// These two cells used to assert the opposite, because the product did the opposite:
		// the field promised "Read aloud in Present", and with a caption present it explained
		// that the caption "overrides the note in read-aloud". Both sentences were true of a
		// ladder that ranked the note above the slide's own content — which is how a private
		// remark reached a recipient's `.vtt`. A note is not a narration source now, so there
		// is nothing for a caption to override and nothing to read aloud, and the copy has to
		// say so on the one surface where an author decides what to put in that box.
		setup('<!-- @meta{layout=kpi} -->\n\n# Q3');
		await goTab('Asides');
		expect(screen.getByText(/Never read aloud, never in the captions/i)).toBeTruthy();
		expect(screen.queryByText(/Read aloud in Present/i)).toBeNull();
	});

	it('says the same thing WITH a caption set — the two channels are independent', async () => {
		// The copy no longer varies on the caption, because the relationship it described is
		// gone: a caption replaces the GENERATED narration, and the note was never part of it.
		setup('<!-- @meta{layout=kpi} -->\n\n# Q3\n\n<!-- @say{The board-facing line.} -->');
		await goTab('Asides');
		expect(screen.getByText(/Never read aloud, never in the captions/i)).toBeTruthy();
		expect(screen.queryByText(/overrides the note/i)).toBeNull();
	});

	it('the say field is separate from the speaker note (both notes coexist)', async () => {
		const { sourceOut } = setup('<!-- @meta{layout=kpi} -->\n\n# Q3\n\n<!-- @note{Say this warmly.} -->');
		await goTab('Asides');
		const cap = screen.getByRole('textbox', { name: 'Say (voice and captions) for this slide' });
		fireEvent.change(cap, { target: { value: 'The board-facing line.' } });
		fireEvent.blur(cap);
		const out = sourceOut();
		expect(out).toContain('<!-- @say{The board-facing line.} -->');
		expect(out).toContain('<!-- @note{Say this warmly.} -->'); // the note survives untouched
	});

	it('the speaker notes field writes an @note and leaves the author’s plain comment alone', async () => {
		const { sourceOut } = setup('<!-- @meta{layout=kpi} -->\n\n# Q3\n\n<!-- TODO: check the Q3 number -->');
		await goTab('Asides');
		const note = screen.getByRole('textbox', { name: 'Speaker notes for this slide' });
		fireEvent.change(note, { target: { value: 'Pause here.' } });
		fireEvent.blur(note);
		// The note is committed; re-render happens via onMutate in the app, but within
		// this unit the last transform holds the note. Now the description on a fresh setup.
		const withNote = sourceOut();
		expect(withNote).toContain('<!-- @note{Pause here.} -->');
		// A plain comment is not a note: setting the note used to delete every one on the slide.
		expect(withNote).toContain('<!-- TODO: check the Q3 number -->');
	});

	it('authors a handout note as an @handout note under the Notes tab', async () => {
		const { sourceOut } = setup('<!-- @meta{layout=kpi} -->\n\n# Q3\n\n<!-- @note{Pause here.} -->');
		await goTab('Asides');
		const box = screen.getByRole('textbox', { name: 'Handout for this slide' });
		fireEvent.change(box, { target: { value: 'Measured over 30 days.' } });
		fireEvent.blur(box);
		const out = sourceOut();
		expect(out).toContain('<!-- @handout{Measured over 30 days.} -->');
		expect(out).toContain('<!-- @note{Pause here.} -->');
	});

	it('an UNCONFIRMED AI draft does NOT commit on blur (a wrong alt is worse than none)', async () => {
		mockGenerate.mockResolvedValue({ status: 'ok', text: 'AI-suggested description.' });
		const { onMutate } = setup('<!-- @meta{layout=kpi} -->\n\n# Q3');
		await goTab('Asides');
		fireEvent.click(screen.getByRole('button', { name: /generate/i }));
		// The draft lands in the field and the confirm affordance appears…
		await screen.findByRole('button', { name: /use it/i });
		expect((screen.getByRole('textbox', { name: 'Alt text for this slide' }) as HTMLTextAreaElement).value).toBe('AI-suggested description.');
		// …but blurring the box must NOT write the unread AI text to the slide.
		fireEvent.blur(screen.getByRole('textbox', { name: 'Alt text for this slide' }));
		expect(onMutate).not.toHaveBeenCalled();
	});

	it('clicking "Use it" commits the AI draft as an @alt note', async () => {
		mockGenerate.mockResolvedValue({ status: 'ok', text: 'AI-suggested description.' });
		const { onMutate, sourceOut } = setup('<!-- @meta{layout=kpi} -->\n\n# Q3');
		await goTab('Asides');
		fireEvent.click(screen.getByRole('button', { name: /generate/i }));
		fireEvent.click(await screen.findByRole('button', { name: /use it/i }));
		expect(onMutate).toHaveBeenCalled();
		expect(sourceOut()).toContain('<!-- @alt{AI-suggested description.} -->');
	});

	it('editing the AI draft by hand takes ownership — a subsequent blur DOES commit', async () => {
		mockGenerate.mockResolvedValue({ status: 'ok', text: 'AI-suggested description.' });
		const { onMutate, sourceOut } = setup('<!-- @meta{layout=kpi} -->\n\n# Q3');
		await goTab('Asides');
		fireEvent.click(screen.getByRole('button', { name: /generate/i }));
		const box = await screen.findByRole('textbox', { name: 'Alt text for this slide' });
		// Typing clears the AI-draft flag (the author now owns the text).
		fireEvent.change(box, { target: { value: 'Edited by hand.' } });
		await waitFor(() => expect(screen.queryByRole('button', { name: /use it/i })).toBeNull());
		fireEvent.blur(box);
		expect(onMutate).toHaveBeenCalled();
		expect(sourceOut()).toContain('<!-- @alt{Edited by hand.} -->');
	});

	it('with no cloud model, the Description offers a Connect button instead of Generate', async () => {
		mockStatus.mockReturnValue({ openRouterReady: false } as ReturnType<typeof useMastroStatus>);
		setup('<!-- @meta{layout=kpi} -->\n\n# Q3');
		await goTab('Asides');
		// Generate is gone (it can't work without cloud); a one-tap Connect stands in.
		expect(screen.queryByRole('button', { name: /generate/i })).toBeNull();
		const connect = screen.getByRole('button', { name: /connect a cloud model/i });
		fireEvent.click(connect);
		expect(mockConnect).toHaveBeenCalledTimes(1);
	});

	it('once a cloud model is connected, the Description shows Generate (not Connect)', async () => {
		mockStatus.mockReturnValue({ openRouterReady: true } as ReturnType<typeof useMastroStatus>);
		setup('<!-- @meta{layout=kpi} -->\n\n# Q3');
		await goTab('Asides');
		expect(screen.getByRole('button', { name: /generate/i })).toBeTruthy();
		expect(screen.queryByRole('button', { name: /connect a cloud model/i })).toBeNull();
	});

	// ── Find + browse ────────────────────────────────────────────────────────
	// The primitive's own semantics live in ui/settings-view.test.tsx; what these
	// assert is the WIRING — that this panel's sections consult it, that a control with
	// no label/control row (the speaker note, a chip group) is still reachable, and that
	// the tabs get out of the way.

	// The search FIELD lives in the scope banner (StudioShell) now, so the round trip from
	// typing to a filtered panel is asserted in studio.controls.test.tsx against the whole
	// shell. What belongs here is what this body does with a query it is handed.
	it('a query reaches a control in a section that is not open', () => {
		const { rerender } = render(
			<SlideContextBody open chunk="<!-- @meta{layout=kpi} -->\n\n# Hi" source="<!-- @meta{layout=kpi} -->\n\n# Hi" slideNumber={1} lintVocab={lintVocab} catalog={catalog} onMutate={vi.fn()} view="group" tier="advanced" onTierChange={vi.fn()} query="" />,
		);
		// Look is the open section, so Chrome's rows are not rendered at all.
		expect(screen.queryByRole('switch', { name: 'Hide pagination' })).toBeNull();
		rerender(
			<SlideContextBody open chunk="<!-- @meta{layout=kpi} -->\n\n# Hi" source="<!-- @meta{layout=kpi} -->\n\n# Hi" slideNumber={1} lintVocab={lintVocab} catalog={catalog} onMutate={vi.fn()} view="group" tier="advanced" onTierChange={vi.fn()} query="page number" />,
		);
		expect(screen.getByRole('switch', { name: 'Hide pagination' })).toBeTruthy();
		expect(screen.queryByRole('radio', { name: 'Dark' })).toBeNull();
	});

	it('finds the speaker note, which is a textarea rather than a settings row', () => {
		// "presenter" belongs to the NOTE block alone — the Notes section's own keywords
		// carry "speaker", which would (correctly) show the section entire and prove
		// nothing about the block-level filter.
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi', undefined, [], 'presenter');
		expect(screen.getByRole('textbox', { name: 'Speaker notes for this slide' })).toBeTruthy();
		// Its two neighbors in the same section stay out: a block filters like a row.
		expect(screen.queryByRole('textbox', { name: 'Say (voice and captions) for this slide' })).toBeNull();
		expect(screen.queryByRole('textbox', { name: 'Alt text for this slide' })).toBeNull();
		expect(screen.queryByRole('textbox', { name: 'Handout for this slide' })).toBeNull();
	});

	it('search results do not move when a value is overridden (hint is not an index)', () => {
		// 14 rows here compute `hint={inherited ? 'from deck' : undefined}`. While `hint`
		// was searched, "deck" returned every axis currently INHERITING and none you had
		// overridden — a search index that changes as you edit the thing being searched.
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi', undefined, [], 'deck');
		// The inherit hint is not a search term, so nothing is surfaced by the word alone.
		expect(screen.queryByLabelText('Slide canvas')).toBeNull();
		expect(screen.queryByLabelText('Spectrum style')).toBeNull();
	});

	it('a group label names the GROUP, so one row\'s name does not return its siblings', () => {
		// The Chrome indent scope was labeled "Hide header footer page number" — a
		// concatenation of its children. A matched group makes every child a hit, so typing
		// one row's name returned all three, and the row-level filter was bypassed.
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi', undefined, [], 'page number');
		expect(screen.getByRole('switch', { name: 'Hide pagination' })).toBeTruthy();
		expect(screen.queryByRole('switch', { name: 'Hide header' })).toBeNull();
		expect(screen.queryByRole('switch', { name: 'Hide footer' })).toBeNull();
	});

	it('the list view drops the tabs and renders every section at once', () => {
		const onMutate = vi.fn();
		render(
			<SlideContextBody open chunk="<!-- @meta{layout=kpi} -->\n\n# Hi" source="<!-- @meta{layout=kpi} -->\n\n# Hi" slideNumber={1} lintVocab={lintVocab} catalog={catalog} onMutate={onMutate} view="list" tier="advanced" onTierChange={vi.fn()} query="" />,
		);
		expect(screen.queryByRole('tab', { name: 'Look' })).toBeNull();
		expect(screen.getByRole('radio', { name: 'Dark' })).toBeTruthy(); // Look
		expect(screen.getByRole('switch', { name: 'Hide pagination' })).toBeTruthy(); // Chrome
		expect(screen.getByRole('heading', { name: 'Chrome' })).toBeTruthy();
	});

	it('the Basic tier is a short list with no tabs — canvas, type scale, clean slide and the note', async () => {
		const onTierChange = vi.fn();
		render(
			<SlideContextBody open chunk="<!-- @meta{layout=kpi} -->\n\n# Hi" source="<!-- @meta{layout=kpi} -->\n\n# Hi" slideNumber={1} lintVocab={lintVocab} catalog={catalog} onMutate={vi.fn()} view="group" tier="basic" onTierChange={onTierChange} query="" />,
		);
		expect(screen.queryByRole('tab', { name: 'Look' })).toBeNull();
		expect(screen.getByRole('radio', { name: 'Dark' })).toBeTruthy(); // Canvas
		expect(screen.getByRole('radio', { name: 'XL' })).toBeTruthy(); // Type scale
		expect(screen.getByRole('switch', { name: /^Silent/ })).toBeTruthy();
		expect(screen.getByRole('textbox', { name: 'Speaker notes for this slide' })).toBeTruthy();
		// An Advanced-only row stays out of Basic.
		expect(screen.queryByRole('switch', { name: 'Hide pagination' })).toBeNull();
		await userEvent.setup().click(screen.getByRole('button', { name: /Advanced has every setting/ }));
		expect(onTierChange).toHaveBeenCalledWith('advanced');
	});

	it('an un-pinned slide reads Auto and shows the deck canvas it inherits', () => {
		const src = '---\ncolor-mode: dark\n---\n\n<!-- @meta{layout=kpi} -->\n\n# Hi';
		setup('<!-- @meta{layout=kpi} -->\n\n# Hi', src);
		// The canvas control is a real 3-way selector (Auto/Light/Dark), even under a
		// dark deck — Light stays a live choice — with an "inherits dark" hint on Auto.
		expect(screen.getByRole('radio', { name: 'Auto' })).toBeTruthy();
		expect(screen.getByRole('radio', { name: 'Light' })).toBeTruthy();
		expect(screen.getByText(/dark · deck/i)).toBeTruthy();
	});
});

describe('a field left open in a live session', () => {
	const SAY = 'Say (voice and captions) for this slide';
	const [mine, theirs] = ['# Mine', '# Theirs'];
	async function live() {
		const onMutate = vi.fn();
		const pin = vi.fn();
		const onResetChange = vi.fn();
		const at = (chunk: string, slideNumber: number, source: string, unit = chunk.split('\n')[0]) => (
			<SlideContextBody open chunk={chunk} source={source} slideNumber={slideNumber} unit={unit as UnitId} lintVocab={lintVocab} catalog={catalog} savedFinish={[]} onMutate={onMutate} onResetChange={onResetChange} pin={pin} placeOf={(u, start) => source.split('\n\n---\n\n').findIndex((x) => x.startsWith(String(u ?? start?.slide)))} view="group" tier="advanced" onTierChange={vi.fn()} query="" />
		);
		const view = render(at(mine, 1, mine));
		await goTab('Asides');
		const say = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: SAY });
		return { onMutate, pin, say, reset: () => onResetChange.mock.lastCall?.[0].dirty as boolean, show: (...a: Parameters<typeof at>) => view.rerender(at(...a)) };
	}
	const both = `${theirs}\n\n---\n\n${mine}`;

	it('keeps what is typed when a slide is added above, and writes it to the slide it was started on', async () => {
		const p = await live();
		fireEvent.focus(p.say());
		fireEvent.change(p.say(), { target: { value: 'about mine' } });
		p.show(mine, 2, both);
		expect(p.say().value).toBe('about mine');
		fireEvent.blur(p.say());
		expect(p.pin).toHaveBeenCalledWith(mine);
		expect(p.onMutate).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ on: both, at: 1 }));
	});

	it('empties the field and starts again when the author goes to another slide', async () => {
		const p = await live();
		fireEvent.focus(p.say());
		fireEvent.change(p.say(), { target: { value: 'about mine' } });
		p.show(theirs, 2, both);
		expect(p.say().value).toBe('');
		fireEvent.change(p.say(), { target: { value: 'about theirs' } });
		fireEvent.blur(p.say());
		expect(p.onMutate).toHaveBeenCalledWith(expect.any(Function), undefined);
	});

	it('writes to the slide now shown when the field was filled again from it', async () => {
		const p = await live();
		fireEvent.focus(p.say());
		p.show(`${mine}\n\n<!-- @say{theirs} -->`, 1, `${mine}\n\n<!-- @say{theirs} -->`);
		expect(p.say().value).toBe('theirs');
		fireEvent.change(p.say(), { target: { value: 'theirs and mine' } });
		fireEvent.blur(p.say());
		expect(p.onMutate).toHaveBeenCalledWith(expect.any(Function), undefined);
	});

	it('keeps typed words on their slide when a co-editor moves it and the field is clicked again', async () => {
		const p = await live();
		p.show(mine, 1, `${mine}\n\n---\n\n${theirs}`);
		fireEvent.focus(p.say());
		fireEvent.change(p.say(), { target: { value: 'about mine' } });
		p.show(theirs, 1, both);
		fireEvent.click(p.say());
		fireEvent.blur(p.say());
		expect(p.onMutate).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ on: both, at: 1, slide: mine }));
	});

	it('has nothing to reset on the slide that took the place of a deleted one', async () => {
		const p = await live();
		p.show(mine, 1, `${mine}\n\n---\n\n${theirs}`);
		// They edited it in the same moment.
		p.show(`${theirs}\n\nEdited.`, 1, `${theirs}\n\nEdited.`);
		expect(p.reset()).toBe(false);
		// An edit of the slide itself can be reset.
		p.show(`${theirs}\n\nMore.`, 1, `${theirs}\n\nMore.`);
		expect(p.reset()).toBe(true);
	});

	it('can still be reset when an edit makes it read like the next slide', async () => {
		const p = await live();
		p.show(theirs, 1, `${theirs}\n\n---\n\n${theirs}`, mine);
		expect(p.reset()).toBe(true);
	});

	it('has nothing to reset on another slide the author went to', async () => {
		const p = await live();
		p.show(theirs, 2, `${mine}\n\n---\n\n${theirs}`);
		expect(p.reset()).toBe(false);
	});
});

describe('words typed for a slide that a co-editor deletes', () => {
	const DECK = 'words-deck';
	const FIELDS = [
		['note', 'Speaker notes'],
		['say', 'Say (voice and captions)'],
		['alt', 'Alt text'],
		['handout', 'Handout'],
		['comment', 'New comment'],
	] as const;
	const [one, two, three] = ['# One', '# Two', '# Three\n\n<!-- @say{three says} -->'];
	const KPI = '<!-- @meta{layout=kpi} -->\n\n## A number';
	const STARTERS = [{ skeleton: KPI }];
	const join = (slides: string[]) => slides.join('\n\n---\n\n');
	beforeEach(() => localStorage.clear());

	/** A deck of slides, each known by its heading, with the panel on slide `at`. A slide written to while `refuse` is on stays as it was. */
	function deck(at = 1, first = [one, two, three]) {
		let query = '';
		let slides = first;
		let here = at;
		let refuse = false;
		let live = true;
		let id = DECK;
		let opened = 0;
		/** The decks a session had since the last draw, this one included. */
		let passed: string[][] = [];
		/** The newest shared deck, where it is not drawn yet. */
		let newest: string[] | null = null;
		/** What the author does after a draw and before its effects. */
		let midway: (() => void) | null = null;
		const pin = vi.fn();
		// A deck that is opened again has new ids.
		const name = (s: string) => `${opened} ${s.split('\n')[0]}`;
		// Slides with one heading are told apart by how many more of them follow.
		const units = (all = slides) => all.map((s, i) => `${name(s)} ${all.slice(i + 1).filter((x) => name(x) === name(s)).length}`);
		const onMutate = vi.fn((fn: (c: string) => string, from?: { at: number }) => {
			if (refuse || newest) return false; // a session refuses a write over words that are not drawn yet
			const n = from?.at ?? here;
			slides = slides.map((s, i) => (i === n ? fn(s) : s));
			draw();
			return true;
		});
		const body = () => (
			<SlideContextBody open deckId={id} chunk={slides[here]} source={join(slides)} slideNumber={here + 1} unit={units()[here] as UnitId} placeOf={(u) => units(newest ?? slides).indexOf(String(u)) /* in the newest text, drawn or not */} lintVocab={lintVocab} catalog={catalog} starters={STARTERS} savedFinish={[]} onMutate={onMutate} pin={live ? pin : undefined} shared={{ between: (_, to) => { midway?.(); return [...passed.map(join), to]; }, seed: () => join(newest ?? slides) }} view="list" tier="advanced" onTierChange={vi.fn()} query={query} />
		);
		let view: ReturnType<typeof render> | null;
		function draw() {
			view?.rerender(body());
		}
		view = render(body());
		return {
			slides: () => slides,
			show: (n: number) => { here = n; draw(); },
			set: (next: string[]) => { slides = next; here = Math.min(here, next.length - 1); draw(); },
			/** Draws `next` while the session has `then` already. */
			setLate: (next: string[], then: string[]) => { slides = next; newest = then; draw(); },
			arrive: () => { slides = newest as string[]; newest = null; draw(); },
			midway: (f: () => void) => { midway = () => { midway = null; f(); }; },
			/** Several changes that are drawn at once. */
			setAtOnce: (...all: string[][]) => { passed = all.slice(0, -1); slides = all.at(-1) as string[]; draw(); passed = []; },
			refuse: (v: boolean) => { refuse = v; },
			pin,
			open: (deckId: string) => { id = deckId; opened++; draw(); },
			endSession: () => { live = false; draw(); },
			search: (q: string) => { query = q; draw(); },
			close: () => { const v = view; view = null; v?.unmount(); },
			reopen: () => { view = render(body()); },
		};
	}
	const box = (name: string) => screen.getByRole<HTMLTextAreaElement>('textbox', { name });
	const type = (name: string, text: string) => {
		fireEvent.focus(box(name));
		fireEvent.change(box(name), { target: { value: text } });
	};
	/** Everywhere the words are saved: the slides and the comments. */
	const saved = (d: ReturnType<typeof deck>, text: string) => [...d.slides(), ...listComments(DECK).map((c) => c.body)].filter((x) => x.includes(text));

	it.each(FIELDS)('keeps the words of %s in the same field, and saves them nowhere until asked', (_, label) => {
		const d = deck();
		type(`${label} for this slide`, 'about two');
		const typedIn = box(`${label} for this slide`);
		d.set([one, three]);
		const kept = box(`${label} for a deleted slide`);
		expect(kept, 'the same element, so the caret and the keyboard stay').toBe(typedIn);
		expect(kept.value).toBe('about two');
		// Typing goes on; leaving, coming back and leaving again save nothing.
		fireEvent.change(kept, { target: { value: 'about two, more' } });
		for (let i = 0; i < 2; i++) {
			fireEvent.focus(kept);
			fireEvent.blur(kept);
		}
		d.show(0);
		d.close();
		d.reopen();
		expect(box(`${label} for a deleted slide`).value).toBe('about two, more');
		expect(saved(d, 'about two')).toEqual([]);
		fireEvent.click(screen.getByRole('button', { name: 'Put on this slide' }));
		expect(saved(d, 'about two, more')).toHaveLength(1);
		expect(screen.queryByRole('textbox', { name: `${label} for a deleted slide` })).toBeNull();
	});

	it("puts them after the slide's own text, and shows that text beside them", () => {
		const d = deck();
		type('Say (voice and captions) for this slide', 'about two');
		d.set([one, three]);
		expect(box('Say (voice and captions) for this slide').value).toBe('three says');
		expect(screen.getByText(/This slide has its own text/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Put on this slide' }));
		expect(d.slides()[1]).toContain('@say{three says\n\nabout two}');
	});

	it('keeps them when the slide refuses them', () => {
		const d = deck();
		type('Handout for this slide', 'about two');
		d.set([one, three]);
		d.refuse(true);
		fireEvent.click(screen.getByRole('button', { name: 'Put on this slide' }));
		expect(box('Handout for a deleted slide').value).toBe('about two');
	});

	it('keeps a comment the browser has no room for, and says so', () => {
		const d = deck();
		type('New comment for this slide', 'about two');
		d.set([one, three]);
		const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
		try {
			fireEvent.click(screen.getByRole('button', { name: 'Put on this slide' }));
			expect(box('New comment for a deleted slide').value).toBe('about two');
			expect(listComments(DECK)).toEqual([]);
			fireEvent.change(box('New comment for a deleted slide'), { target: { value: 'about two!' } });
			expect(screen.getByText(/until you close this tab/)).toBeTruthy();
		} finally {
			full.mockRestore();
			for (const w of waitingWords(DECK)) dropWords(DECK, w.id); // out of the tab's memory too
		}
	});

	it('does not say a slide was deleted when a comment was only not added yet', () => {
		const d = deck();
		type('New comment for this slide', 'about two');
		d.close();
		d.reopen();
		expect(screen.queryByText(/was deleted|is back/)).toBeNull();
		expect(screen.getByText(/These words are not saved on slide 2 yet/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Put on slide 2' }));
		expect(listComments(DECK).map((c) => [c.slide, c.body])).toEqual([[2, 'about two']]);
	});

	it.each(FIELDS)('shows the words of %s whatever is searched for', (_, label) => {
		const d = deck();
		type(`${label} for this slide`, 'about two');
		d.set([one, three]);
		d.search('zebra');
		expect(box(`${label} for a deleted slide`).value).toBe('about two');
	});

	it('have a hold on their start of their own, so a press in the panel does not take it', () => {
		const d = deck();
		type('Say (voice and captions) for this slide', 'about two');
		expect(d.pin).toHaveBeenCalledWith(join([one, two, three]), 'say');
		fireEvent.click(box('Say (voice and captions) for this slide'));
		expect(d.pin.mock.lastCall?.[1]).toBeUndefined();
		fireEvent.blur(box('Say (voice and captions) for this slide'));
		expect(d.slides()[1]).toContain('@say{about two}');
	});

	it('count as saved when only a space or an empty line was added', () => {
		const mine = '# Two\n\n<!-- @say{about two} -->';
		const d = deck(1, [one, mine, three]);
		type('Say (voice and captions) for this slide', 'about two\n');
		fireEvent.blur(box('Say (voice and captions) for this slide'));
		d.show(0);
		expect(document.querySelector('[data-waiting-words]')).toBeNull();
		expect(d.slides()[1]).toBe(mine);
	});

	it('wait where a reload keeps them when the save is refused, and say so when their slide goes after that', () => {
		const d = deck();
		type('Say (voice and captions) for this slide', 'about two');
		d.refuse(true);
		fireEvent.blur(box('Say (voice and captions) for this slide'));
		expect(screen.getByText(/These words are not saved on slide 2 yet/)).toBeTruthy();
		d.close();
		d.reopen();
		expect(box('Say (voice and captions), not saved').value).toBe('about two');
		type('Handout for this slide', 'for two');
		fireEvent.blur(box('Handout for this slide'));
		d.set([one, three]);
		expect(box('Handout for a deleted slide').value).toBe('for two');
	});

	it('are saved on their own slide after the session has ended and a slide above is gone', () => {
		const d = deck();
		type('Say (voice and captions) for this slide', 'about two');
		d.set([two, three]);
		d.show(0);
		d.endSession();
		fireEvent.blur(box('Say (voice and captions) for this slide'));
		expect(saved(d, 'about two').map((s) => s.split('\n')[0])).toEqual(['# Two']);
	});

	it('are none when a letter was typed and deleted again, whatever happens to the slide next', () => {
		const [was, now] = ['# Two\n\n<!-- @say{two says} -->\n\nBody.', '# Two\n\n<!-- @say{two says more} -->\n\nBody.'];
		for (const leaves of [true, false]) {
			for (const next of [[one, now, three], [one, three]]) {
				const d = deck(1, [one, was, three]);
				type('Say (voice and captions) for this slide', 'two saysx');
				type('Say (voice and captions) for this slide', 'two says');
				if (leaves) fireEvent.blur(box('Say (voice and captions) for this slide'));
				d.set(next);
				d.show(0);
				expect(waitingWords(DECK)).toEqual([]);
				expect(d.slides(), 'and nothing is written').toEqual(next);
				d.close();
			}
		}
	});

	it('are saved on their slide when a co-editor moved it, though the session lost it', () => {
		for (const follow of [true, false]) {
			const d = deck();
			type('Say (voice and captions) for this slide', 'about two');
			d.set([one, three, two]);
			if (follow) d.show(2);
			fireEvent.blur(box('Say (voice and captions) for this slide'));
			expect(d.slides()).toEqual([one, three, expect.stringContaining('@say{about two}')]);
			expect(waitingWords(DECK)).toEqual([]);
			d.close();
		}
	});

	it('of a comment not added are not said to be for a deleted slide when another deck opens', () => {
		const d = deck();
		type('New comment for this slide', 'about two');
		d.open('other-deck');
		expect(waitingWords(DECK).filter((w) => w.gone)).toEqual([]);
		d.open(DECK);
		expect(screen.queryByText(/was deleted|is back/)).toBeNull();
	});

	it('wait beside the other text when a co-editor saves the same field first', () => {
		const d = deck();
		type('Say (voice and captions) for this slide', 'mine');
		const typing = box('Say (voice and captions) for this slide');
		d.set([one, '# Two\n\n<!-- @say{theirs} -->', three]);
		expect(box('Say (voice and captions) for this slide').value).toBe('theirs');
		expect(box('Say (voice and captions), not saved')).toBe(typing);
		expect(typing.value).toBe('mine');
		fireEvent.click(screen.getByRole('button', { name: 'Put on slide 2' }));
		expect(d.slides()[1]).toContain('@say{theirs\n\nmine}');
	});

	it('discards them when asked', () => {
		const d = deck();
		type('Handout for this slide', 'about two');
		d.set([one, three]);
		fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
		expect(screen.queryByRole('textbox', { name: 'Handout for a deleted slide' })).toBeNull();
		expect(localStorage.length).toBe(0);
		expect(saved(d, 'about two')).toEqual([]);
	});

	/** What a draw sets off has run: it waits for one timer of 0 ms, and this one starts after it. */
	const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 0))); // flaky-ok: timers of one delay run in order, so this follows the timer it waits for, however slow the machine
	const SAY = 'Say (voice and captions)';
	it.each(FIELDS.filter(([name]) => name !== 'comment'))('of %s go back on their slide by themselves when Undo brings it back', async (name, label) => {
		const d = deck();
		type(`${label} for this slide`, 'about two');
		d.set([one, three]);
		await settle();
		d.set([one, two, three]);
		await settle();
		expect(d.slides()).toEqual([one, expect.stringContaining(`@${name}{about two}`), three]);
		expect(waitingWords(DECK)).toEqual([]);
	});

	it('go back in place of the text they were made from', async () => {
		const mine = '# Two\n\n<!-- @say{A} -->';
		const d = deck(1, [one, mine, three]);
		type(`${SAY} for this slide`, 'A and B');
		d.set([one, three]);
		await settle();
		d.set([one, mine, three]);
		await settle();
		expect(d.slides()[1]).toBe('# Two\n\n<!-- @say{A and B} -->');
	});

	it('wait for a press when the panel was not there: the deck it opens on can be an old copy', async () => {
		const d = deck();
		type(`${SAY} for this slide`, 'about two');
		d.set([one, three]);
		await settle();
		d.close();
		d.reopen();
		await settle();
		d.set([one, two, three]);
		await settle();
		expect(saved(d, 'about two')).toEqual([]);
		fireEvent.click(screen.getByRole('button', { name: 'Put on slide 2' }));
		expect(d.slides()[1]).toContain('@say{about two}');
	});

	it('of two fields, and of two people, all go back on the one slide', async () => {
		const d = deck();
		type(`${SAY} for this slide`, 'my say');
		type('Handout for this slide', 'my handout');
		type('New comment for this slide', 'my comment');
		d.set([one, three]);
		await settle();
		d.set([one, two, three]);
		// The other's words go on it first.
		d.set([one, `${two}\n\n<!-- @alt{theirs} -->`, three]);
		await settle();
		await settle();
		for (const words of ['@alt{theirs}', '@say{my say}', '@handout{my handout}']) expect(d.slides()[1]).toContain(words);
		// A comment waits for its button, which still knows the slide.
		fireEvent.click(screen.getByRole('button', { name: 'Put on slide 2' }));
		expect(waitingWords(DECK)).toEqual([]);
	});

	it('wait while a press is on its way, and while Tab goes to Discard', async () => {
		const back = async () => {
			const d = deck();
			type(`${SAY} for this slide`, 'about two');
			box(`${SAY} for this slide`).focus();
			d.set([one, three]);
			await settle();
			d.set([one, two, three]);
			await settle();
			return d;
		};
		const pressing = await back();
		const other = screen.getByLabelText('Handout for this slide');
		fireEvent.pointerDown(other);
		act(() => other.focus());
		await settle();
		fireEvent.pointerUp(other);
		await settle();
		expect(saved(pressing, 'about two'), 'nothing moves before the click').toEqual([]);
		await waitFor(() => expect(pressing.slides()[1]).toContain('@say{about two}'));
		pressing.close();
		const tabbing = await back();
		const discard = screen.getByRole('button', { name: 'Discard' });
		act(() => {
			box(`${SAY} for a deleted slide`).blur();
			discard.focus();
		});
		await settle();
		expect(document.activeElement).toBe(discard);
		expect(saved(tabbing, 'about two')).toEqual([]);
	});

	it('go back only once their author has left the field, and not under a press on Discard', async () => {
		const back = async () => {
			const d = deck();
			type(`${SAY} for this slide`, 'about two');
			box(`${SAY} for this slide`).focus();
			d.set([one, three]);
			await settle();
			d.set([one, two, three]);
			await settle();
			expect(saved(d, 'about'), 'the author is still typing').toEqual([]);
			fireEvent.change(box(`${SAY} for a deleted slide`), { target: { value: 'about two, more' } });
			return d;
		};
		const left = await back();
		act(() => box(`${SAY} for a deleted slide`).blur());
		await settle();
		expect(left.slides()[1]).toContain('@say{about two, more}');
		left.close();
		const thrown = await back();
		const discard = screen.getByRole('button', { name: 'Discard' });
		// Safari gives a pressed button no focus: the field is left for nothing at all.
		fireEvent.pointerDown(discard);
		act(() => box(`${SAY} for a deleted slide`).blur());
		await settle();
		fireEvent.click(discard);
		expect(saved(thrown, 'about')).toEqual([]);
		expect(waitingWords(DECK)).toEqual([]);
	});

	it('wait for a press when the slide that is back may be another one', async () => {
		const NEW = '<!-- @meta{content} -->\n\n## New slide\n\nReplace this with your point.';
		for (const [why, before, after] of [
			['two read the same now', [one, two, three], [one, two, two, three]],
			['a slide that reads the same was there all along', [one, two, two, three], [one, two, three]],
			['nobody has written on it yet', [one, NEW, three], [one, NEW, three]],
			['nobody has written on it yet, whatever its look', [one, KPI, three], [one, KPI.replace('kpi', 'kpi ops'), three]],
			['somebody typed the same words on another slide', [one, two, three], [one, two]],
			['the field has other words by now', [one, two, three], [one, `${two}\n\n<!-- @say{theirs} -->`, three]],
		] as const) {
			const d = deck(1, [...before]);
			type(`${SAY} for this slide`, 'about two');
			d.set(before.filter((_, i) => i !== 1));
			await settle();
			d.set([...after]);
			await settle();
			d.show(0);
			await settle();
			expect(saved(d, 'about two'), why).toEqual([]);
			expect(waitingWords(DECK), why).toHaveLength(1);
			d.close();
			localStorage.clear();
		}
	});

	it('are not said to be for a slide that only reads like theirs, its notes aside', async () => {
		const twin = '# Two\n\n<!-- @note{another slide} -->';
		const d = deck(1, [one, two, twin]);
		type(`${SAY} for this slide`, 'about two');
		const waits = () => document.querySelector('[data-waiting-words] p')?.textContent;
		d.set([one, twin]);
		await settle();
		expect(waits()).toContain('was deleted');
		expect(screen.queryByRole('button', { name: 'Put on slide 2' })).toBeNull();
		// A reload knows it too.
		d.close();
		d.reopen();
		expect(waits()).toContain('was deleted');
		// Theirs is back, exactly as it was: now it is known.
		d.set([one, two, twin]);
		await settle();
		expect(screen.getByRole('button', { name: 'Put on slide 2' })).toBeTruthy();
		expect(saved(d, 'about two')).toEqual([]);
	});

	it("go back when a slow browser draws the slide only once somebody else's words are on it", async () => {
		const d = deck();
		type(`${SAY} for this slide`, 'about two');
		d.set([one, three]);
		await settle();
		d.setAtOnce([one, two, three], [one, `${two}\n\n<!-- @say{theirs} -->`, three], [one, `${two}\n\n<!-- @alt{theirs} -->`, three]);
		await settle();
		expect(d.slides()[1]).toContain('@alt{theirs}');
		expect(d.slides()[1]).toContain('@say{about two}');
	});

	it("go behind somebody else's words for the same field only when both go back in one moment, however slow the browser", async () => {
		const theirs = `${two}\n\n<!-- @say{theirs} -->`;
		const d = deck();
		type(`${SAY} for this slide`, 'mine');
		d.set([one, three]);
		await settle();
		d.setAtOnce([one, two, three], [one, theirs, three]);
		await settle();
		expect(d.slides()[1]).toContain('@say{theirs\n\nmine}');
		d.close();
		// Their author was still in the box when it came back: that moment has passed.
		const e = deck();
		type(`${SAY} for this slide`, 'mine');
		e.set([one, three]);
		await settle();
		box(`${SAY} for a deleted slide`).focus();
		e.setAtOnce([one, two, three], [one, theirs, three]);
		await settle();
		act(() => box(`${SAY} for a deleted slide`).blur());
		await settle();
		expect(saved(e, 'mine')).toEqual([]);
		expect(waitingWords(DECK)).toHaveLength(1);
	});

	it("go back also when somebody else's words have come in but are not drawn yet", async () => {
		const d = deck();
		type(`${SAY} for this slide`, 'mine');
		d.set([one, three]);
		await settle();
		d.setLate([one, two, three], [one, `${two}\n\n<!-- @say{theirs} -->`, three]);
		await settle();
		d.arrive();
		await settle();
		expect(d.slides()[1]).toContain('@say{theirs\n\nmine}');
		expect(waitingWords(DECK)).toEqual([]);
	});

	it('know their slide by its own text, also while a browser has not yet drawn where somebody moved it', async () => {
		const theirs = '# Two\n\n<!-- @say{theirs} -->';
		const d = deck();
		type(`${SAY} for this slide`, 'mine');
		d.set([one, theirs, three]);
		await settle();
		d.setLate([one, theirs, three], [theirs, one, three]);
		await settle();
		expect(waitingWords(DECK).map((w) => w.slide.split('\n')[0])).toEqual(['# Two']);
		d.arrive();
		await settle();
		expect(waitingWords(DECK).map((w) => w.slide.split('\n')[0])).toEqual(['# Two']);
	});

	it('keep a letter typed in their box just as their slide changes', async () => {
		const d = deck();
		type(`${SAY} for this slide`, 'about two');
		const typing = box(`${SAY} for this slide`);
		typing.focus();
		d.set([one, three]);
		d.set([one, two, three]);
		d.midway(() => fireEvent.change(typing, { target: { value: 'about twoX' } }));
		d.set([one, `${two}\n\n<!-- @alt{theirs} -->`, three]);
		await settle();
		expect(box(`${SAY} for a deleted slide`).value).toBe('about twoX');
		expect(waitingWords(DECK)[0].slide).toContain('@alt{theirs}');
	});

	it('wait for a press when somebody else changed the same old text and went on first: both would hold it', async () => {
		const old = `${two}\n\n<!-- @say{Welcome everyone} -->`;
		const d = deck(1, [one, old, three]);
		type(`${SAY} for this slide`, 'Welcome everyone, from me');
		d.set([one, three]);
		await settle();
		d.setAtOnce([one, old, three], [one, old.replace('everyone', 'everyone, from them'), three]);
		await settle();
		expect(d.slides()[1]).not.toContain('from me');
		expect(box(`${SAY} for a deleted slide`).value).toBe('Welcome everyone, from me');
		expect(screen.getByRole('button', { name: 'Put on slide 2' })).toBeTruthy();
	});

	it('wait when a slide that only reads like theirs, its notes aside, comes back in its place', async () => {
		const twin = (note: string) => `# Two\n\n<!-- @note{${note}} -->`;
		for (const mine of [two, twin('mine')]) {
			// Somebody had deleted the other one before these words were typed.
			const d = deck(1, [one, mine, three]);
			type(`${SAY} for this slide`, 'about two');
			d.set([one, three]);
			await settle();
			d.set([one, twin('another slide'), three]);
			await settle();
			expect(saved(d, 'about two'), mine).toEqual([]);
			expect(document.querySelector('[data-waiting-words] p')?.textContent, mine).toContain('was deleted');
			expect(screen.queryByRole('button', { name: 'Put on slide 2' }), mine).toBeNull();
			d.close();
			localStorage.clear();
		}
	});

	it('wait for their own slide when it is edited, not for one that only reads like it was, its notes aside', () => {
		const d = deck(1, [one, two, three, '# Two\n\n<!-- @note{another slide} -->']);
		type(`${SAY} for this slide`, 'mine');
		d.set([one, '# Two\n\n<!-- @say{theirs} -->', three, '# Two\n\n<!-- @note{another slide} -->']);
		d.set([one, '# Two\n\nedited\n\n<!-- @say{theirs} -->', three, '# Two\n\n<!-- @note{another slide} -->']);
		expect(screen.queryByRole('button', { name: 'Put on slide 4' })).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Put on slide 2' }));
		expect(d.slides()[1]).toContain('@say{theirs\n\nmine}');
	});

	it('wait when the slide came back and went again, and somebody then typed one like it', async () => {
		const d = deck(1, [one, two, three]);
		type(`${SAY} for this slide`, 'about two');
		d.set([one, three]);
		await settle();
		box(`${SAY} for a deleted slide`).focus(); // its author is in the box, so the words stay there
		d.set([one, two, three]);
		await settle();
		d.set([one, three]);
		await settle();
		d.set([one, '# Two']); // typed over slide three: no slide more
		await settle();
		act(() => box(`${SAY} for a deleted slide`).blur());
		await settle();
		expect(saved(d, 'about two')).toEqual([]);
		expect(waitingWords(DECK)).toHaveLength(1);
	});

	it('wait when a co-editor wrote in the field before the slide went', async () => {
		const d = deck();
		type(`${SAY} for this slide`, 'mine');
		const theirs = '# Two\n\n<!-- @say{theirs} -->';
		d.set([one, theirs, three]);
		await settle();
		d.set([one, three]);
		await settle();
		d.set([one, theirs, three]);
		await settle();
		expect(d.slides()[1]).toBe(theirs);
		expect(waitingWords(DECK).map((w) => w.text)).toEqual(['mine']);
	});

	it('go back once when the deck is open in two tabs', async () => {
		const d = deck();
		type(`${SAY} for this slide`, 'about two');
		d.set([one, three]);
		await settle();
		// The other tab was first: its words are gone from the store, and this tab has not heard yet.
		localStorage.clear();
		d.set([one, two, three]);
		await settle();
		expect(saved(d, 'about two')).toEqual([]);
	});

	it('wait when their slide refuses them, and are tried once', async () => {
		const d = deck();
		type(`${SAY} for this slide`, 'about two');
		d.set([one, three]);
		await settle();
		d.refuse(true);
		d.set([one, two, three]);
		await settle();
		d.show(0);
		await settle();
		d.refuse(false);
		expect(waitingWords(DECK)).toHaveLength(1);
		fireEvent.click(screen.getByRole('button', { name: 'Put on slide 2' }));
		expect(d.slides()[1]).toContain('@say{about two}');
	});

	it('are kept when their slide went before the write that leaving the field makes', () => {
		const d = deck();
		type('Say (voice and captions) for this slide', 'about two');
		d.refuse(true); // the co-editor's change is in the shared deck, and not drawn yet
		fireEvent.blur(box('Say (voice and captions) for this slide'));
		d.refuse(false);
		d.set([one, three]);
		expect(box('Say (voice and captions) for a deleted slide').value).toBe('about two');
		expect(saved(d, 'about two')).toEqual([]);
	});

	it('are kept when the slide cannot take them', () => {
		const broken = '# Two\n\n<!-- @meta{layout=content}';
		const d = deck(1, [one, broken, three]);
		type('Say (voice and captions) for this slide', 'about two');
		fireEvent.blur(box('Say (voice and captions) for this slide'));
		expect(saved(d, 'about two')).toEqual([]);
		d.show(0);
		expect(box('Say (voice and captions), not saved').value).toBe('about two');
		expect(screen.queryByText(/was deleted/)).toBeNull();
	});

	it('are saved on their own slide when the panel goes to another slide, or closes, before the field is left', () => {
		const d = deck();
		type('Say (voice and captions) for this slide', 'about two');
		d.show(0);
		expect(d.slides()[1]).toContain('@say{about two}');
		expect(box('Say (voice and captions) for this slide').value).toBe('');
		type('Handout for this slide', 'about one');
		d.close();
		expect(d.slides()[0]).toContain('@handout{about one}');
	});

	it('an emptied field leaves nothing to wait', () => {
		const d = deck(2);
		fireEvent.focus(box('Say (voice and captions) for this slide'));
		fireEvent.change(box('Say (voice and captions) for this slide'), { target: { value: '' } });
		d.set([one, two]);
		expect(screen.queryByText(/was deleted/)).toBeNull();
	});

	it('an AI draft is saved by "Use it" after the author has been in its field', async () => {
		vi.mocked(generateDescription).mockResolvedValueOnce({ status: 'ok', text: 'A bar chart.' });
		const d = deck();
		fireEvent.click(screen.getByRole('button', { name: /generate/i }));
		const use = await screen.findByRole('button', { name: /use it/i });
		fireEvent.focus(box('Alt text for this slide'));
		fireEvent.blur(box('Alt text for this slide'));
		expect(d.slides()[1]).toBe(two);
		fireEvent.click(use);
		expect(d.slides()[1]).toContain('@alt{A bar chart.}');
	});

	it('an AI draft of the alt text goes with its slide', async () => {
		mockGenerate.mockResolvedValue({ status: 'ok', text: 'AI words about two.' });
		const d = deck();
		fireEvent.click(screen.getByRole('button', { name: /generate/i }));
		await screen.findByRole('button', { name: /use it/i });
		d.set([one, three]);
		expect(screen.queryByRole('button', { name: /use it/i })).toBeNull();
		expect(box('Alt text for this slide').value).toBe('');
	});

	it.each<[string, (d: ReturnType<typeof deck>) => void]>([
		['its slide was deleted', (d) => d.set([one, three])],
		['the panel went to another slide', (d) => d.show(0)],
	])('an AI draft that comes after %s is used nowhere, and the field says so', async (_, change) => {
		let answer: (r: { status: 'ok'; text: string }) => void = () => {};
		mockGenerate.mockReturnValueOnce(new Promise((done) => { answer = done; }));
		const d = deck();
		fireEvent.click(screen.getByRole('button', { name: /generate/i }));
		change(d);
		await act(async () => answer({ status: 'ok', text: 'AI words about two.' }));
		expect(screen.getAllByText(/was for another slide, so it was not used/).length).toBeGreaterThan(0);
		expect(screen.queryByRole('button', { name: /use it/i })).toBeNull();
		expect(box('Alt text for this slide').value).toBe('');
		expect(d.slides().join()).not.toContain('AI words');
	});
});
