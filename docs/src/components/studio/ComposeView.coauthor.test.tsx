import { cleanup, render } from '@testing-library/react';
import { splitBlock } from 'prosemirror-commands';
import { splitListItem } from 'prosemirror-schema-list';
import type { EditorView } from 'prosemirror-view';
import { expect, it, vi } from 'vitest';

// An author types in Compose, words with a space or an Enter between, while someone else moves that slide, writes on it and
// adds slides, at random and from fixed seeds. No word may be lost, doubled or land on another slide, and the space or new line
// the author typed stays. Written for #4879 by the session of #4693, which found two changes in a row between two keys.
vi.mock('prosemirror-view', async (original) => (await import('../../test/live-view')).capturing(await original<typeof import('prosemirror-view')>()));

import { caretBehind, live } from '../../test/live-view';
import { seeded } from '../../test/seeded';
import { ComposeView } from './ComposeView';

const SEP = '\n\n---\n\n';
const META = '<!-- @meta{layout=content} -->\n\n';
const BODIES = ['the caret line', '- a bullet\n- the caret line', 'the caret line\n\nunder it', '- the caret line\n- under it', '## the caret line', 'some **the caret line**'];
const CHANGES = ['move', 'move', 'title', 'below', 'other', 'behind', 'top', 'new'] as const;
const mineAt = (slides: string[]) => slides.findIndex((s) => s.includes('# Mine'));

/** One author and one other person on one deck: what was typed, and the deck they end with. */
function session(seed: number) {
	const next32 = seeded(seed);
	const r = () => next32(2 ** 32) / 2 ** 32;
	const pick = <T,>(of: readonly T[]) => of[Math.floor(r() * of.length)];
	let deck = ['# One\n\nbody one', `# Mine\n\n${pick(BODIES)}`, '# Three\n\n- x\n- y', '# Last\n\nbody last'].map((s) => META + s).join(SEP);
	const onChange = (text: string) => {
		deck = text;
	};
	const shown = render(<ComposeView source={deck} onChange={onChange} />);
	const show = () => shown.rerender(<ComposeView source={deck} onChange={onChange} />);
	const view = live.view as EditorView;
	view.dom.focus();
	caretBehind(view, 'the caret line');

	const words = ['line'];
	const keys: string[] = [];
	const log: string[] = [];
	let marks = 0;
	const other = () => {
		const s = deck.split(SEP);
		const i = mineAt(s);
		if (i < 0) return;
		const t = `T${marks}`;
		const what = pick(CHANGES);
		const next = (i + 1) % s.length;
		if (what === 'move') {
			const [mine] = s.splice(i, 1);
			s.splice(pick([0, 1, 2, 3].filter((x) => x !== i)), 0, mine);
		} else if (what === 'title') s[i] = s[i].replace('# Mine', `# Mine ${t}`);
		else if (what === 'below') s[i] = `${s[i].trimEnd()}\n\n${t}${i === s.length - 1 ? '\n' : ''}`;
		else if (what === 'top') s[i] = s[i].replace(/(# Mine.*)/, `$1\n\n${t}`);
		else if (what === 'behind') s[i] = s[i].replace(new RegExp(`(${words.at(-1)}\\**)(?=\\s|$)`), `$1 ${t}`);
		else if (what === 'new') s.splice(Math.floor(r() * (s.length + 1)), 0, `${META}# New ${t}`);
		else s[next] = `${s[next].trimEnd()} ${t}`;
		if (what !== 'move') {
			if (!s.join(SEP).includes(t)) return;
			marks++;
		}
		log.push(what === 'move' ? what : `${what} ${t}`);
		deck = s.join(SEP);
		show();
	};
	for (let n = 0, steps = 3 + Math.floor(r() * 4); n < steps; n++) {
		const key = r() < 0.55 ? 'space' : 'Enter';
		if (key === 'space') view.dispatch(view.state.tr.insertText(' '));
		else if (view.state.selection.$head.node(-1)?.type.name === 'list_item') splitListItem(view.state.schema.nodes.list_item)(view.state, view.dispatch);
		else splitBlock(view.state, view.dispatch);
		log.push(key);
		if (r() < 0.6) show();
		if (r() < 0.6) {
			other();
			if (r() < 0.3) other();
		}
		const word = `w${n}${pick(['abc', 'de', 'f'])}`;
		for (const c of word) {
			view.dispatch(view.state.tr.insertText(c));
			if (r() < 0.4) show();
			if (r() < 0.06) other();
		}
		keys.push(key);
		words.push(word);
		log.push(word);
		if (r() < 0.3) {
			show();
			other();
		}
	}
	show();
	cleanup();
	return { deck, words, keys, marks, log: log.join(', ') };
}

/** What is wrong with the deck a session ended with. */
function faults({ deck, words, keys, marks }: ReturnType<typeof session>): string[] {
	const slides = deck.split(SEP).map((s) => s.replaceAll('**', ''));
	const mine = slides[mineAt(slides)];
	if (!mine) return ['the slide lost its heading'];
	const out: string[] = [];
	for (const w of words.slice(1)) {
		const times = deck.split(w).length - 1;
		if (times !== 1) out.push(`${w} is there ${times} times`);
		else if (!mine.includes(w)) out.push(`${w} is on another slide`);
	}
	for (let t = 0; t < marks; t++) if (!new RegExp(`T${t}(?!\\d)`).test(deck)) out.push(`T${t}, the other person's, is gone`);
	if (out.length) return out;
	keys.forEach((key, n) => {
		const [a, b] = [mine.indexOf(words[n]) + words[n].length, mine.indexOf(words[n + 1])];
		if (b < a) out.push(`${words[n + 1]} is before ${words[n]}`);
		else if (!(key === 'space' ? /^( T\d+)* +(T\d+ +)*$/ : /\n/).test(mine.slice(a, b))) out.push(`no ${key} before ${words[n + 1]}`);
	});
	return out;
}

// The first ones, and each that failed while this was built.
const SEEDS = [...Array.from({ length: 40 }, (_, i) => i + 1), 43, 59, 134, 153, 201, 205, 236, 287, 289, 1232, 1240, 1381, 1418, 1906, 1978, 2219, 2302];
it.each(SEEDS)('what the author types stays whole and on its slide while someone else changes it (seed %i)', (seed) => {
	const end = session(seed);
	expect(faults(end), `${end.log}\n${end.deck}`).toEqual([]);
});
