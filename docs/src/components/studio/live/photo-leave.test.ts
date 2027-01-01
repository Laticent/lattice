// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { assetNamesIn } from '../media-urls';
import { PhotoLeave, SETTLE_MS } from './photo-leave';

/** A deck with a rule beside it. `own` and `guest` change it; each change is a second after the last. */
function deck(text: string, start: 'mine' | 'theirs' = 'mine') {
	const rule = new PhotoLeave({ [start]: assetNamesIn(text) });
	let now = 1_000_000;
	const put = (by: 'self' | 'undo' | 'other') => (find: string, insert: string) => {
		const from = find ? text.indexOf(find) : text.length;
		if (from < 0) throw new Error(`no ${find}`);
		rule.changed({ before: text, from, to: from + find.length, insert }, by, now);
		text = text.slice(0, from) + insert + text.slice(from + find.length);
		now += 1000;
	};
	const type = (by: 'self' | 'other') => (words: string) => {
		for (const c of words) put(by)('', c);
	};
	return {
		rule,
		own: put('self'),
		ownUndo: put('undo'),
		guest: put('other'),
		ownTypes: type('self'),
		guestTypes: type('other'),
		may: (name: string, wait = SETTLE_MS) => rule.may(name, new Set(assetNamesIn(text)), now + wait),
		now: () => now,
	};
}

describe('which photos may leave', () => {
	it('sends what was in the deck at the start, and what its own person adds, pasted or typed', () => {
		const d = deck('# A\n\n![](asset:team)\n');
		expect(d.may('team')).toBe(true);
		d.own('', '\n![](asset:office)\n');
		d.ownTypes('![](asset:hero-2)');
		expect([d.may('office'), d.may('hero-2')]).toEqual([true, true]);
	});

	it('never sends a photo because a guest wrote its name', () => {
		const d = deck('# A\n');
		d.guest('', '![](asset:salary)\n');
		d.guestTypes('![](asset:contract)\n');
		expect([d.may('salary'), d.may('contract')]).toEqual([false, false]);
	});

	it('a guest’s name stays theirs when this person moves it, undoes its deletion or rewrites around it', () => {
		const d = deck('# A\n');
		d.guest('', '![](asset:salary)\n');
		d.own('![](asset:salary)\n', '');
		d.ownUndo('', '![](asset:salary)\n');
		d.own('![](asset:salary)\n', '# New words\n\n![bg](asset:salary)\n');
		expect(d.may('salary')).toBe(false);
	});

	it('a guest can’t complete this person’s name, before or behind it', () => {
		const behind = deck('# A\n');
		behind.ownTypes('![](asset:sal');
		behind.guestTypes('ary)');
		expect(behind.may('salary')).toBe(false);
		// The rest of the name stands there already when this person types its beginning.
		const waiting = deck('x|ary)\n');
		waiting.own('|', 'asset:sal');
		expect(waiting.may('salary')).toBe(false);
		const colon = deck('asset|salary\n');
		colon.own('|', ':');
		expect(colon.may('salary')).toBe(false);
	});

	it('a guest’s name stays theirs when this person changes it at once and a rewrite puts it back', () => {
		const d = deck('# A\n');
		d.guest('', '![](asset:salary)\n');
		d.own('salary', 'salary-2');
		d.own('![](asset:salary-2)', '![](asset:salary)');
		expect(d.may('salary')).toBe(false);
	});

	it('an Undo that brings back a guest’s letters makes no photo leave', () => {
		const d = deck('![](|)\nsalary\n');
		d.own('salary', '');
		d.guest('|', 'asset:|');
		d.ownUndo('|', 'salary');
		expect(d.may('salary')).toBe(false);
	});

	it('a photo taken out at once and brought back with Undo still leaves', () => {
		const d = deck('# A\n');
		d.own('', '![](asset:team)\n');
		d.own('![](asset:team)\n', '');
		d.ownUndo('', '![](asset:team)\n');
		expect(d.may('team')).toBe(true);
	});

	it('this person may change a name they wrote, also in its middle', () => {
		const d = deck('![](asset:team-1-wide)\n');
		d.own('1', '2');
		expect(d.may('team-2-wide')).toBe(true);
	});

	it('a name on the way to another is not in the deck: not now, and not when a guest writes it later', () => {
		const d = deck('# A\n');
		d.ownTypes('![](asset:her');
		expect(d.may('her', 0)).toBe(false);
		d.ownTypes('o)\n');
		d.guest('', '![](asset:her)\n');
		expect([d.may('hero'), d.may('her')]).toEqual([true, false]);
	});

	it('typing past a name that was there from the start does not take it away', () => {
		const d = deck('![](asset:team)\n');
		d.ownTypes('![](asset:team-2)\n');
		expect([d.may('team'), d.may('team-2')]).toEqual([true, true]);
	});

	it('a name a guest passed by while typing is free for this person', () => {
		const d = deck('# A\n');
		d.guestTypes('![](asset:hero)\n');
		d.own('', '![](asset:her)\n');
		expect([d.may('her'), d.may('hero')]).toEqual([true, false]);
	});

	it('a photo that is no longer in the deck stays here', () => {
		const d = deck('![](asset:team)\n');
		d.own('![](asset:team)', '');
		expect(d.may('team')).toBe(false);
	});

	it('picking the photo itself is this person’s word, whoever wrote the name first', () => {
		const d = deck('# A\n');
		d.guest('', '![](asset:salary)\n');
		d.rule.picked('Salary', d.now());
		expect(d.may('salary')).toBe(true);
		expect(d.rule.saved()).toEqual({ mine: ['salary'], theirs: [] });
	});

	it('who joins somebody else’s deck sends nothing that was in it, and a reload keeps who wrote what', () => {
		const d = deck('![](asset:team)\n', 'theirs');
		d.own('', '![](asset:mine)\n');
		const again = new PhotoLeave(d.rule.saved());
		const used = new Set(['team', 'mine']);
		expect([again.may('team', used, d.now()), again.may('mine', used, d.now())]).toEqual([false, true]);
	});

	it('random changes by two people: a name leaves only when its own person wrote every letter of it', () => {
		const RUNS = Number(process.env.RUNS ?? 300);
		const pieces = ['asset:', 'a', 'b', 'ab', ')', ' ', '-', 'asset:a', 'asset:ab ', '\n', '.', 'c', ':', 'asset'];
		let left = 0;
		for (let seed = 1; seed <= RUNS; seed++) {
			let x = seed * 48271;
			const rnd = (n: number) => {
				x = (x * 48271) % 2147483647;
				return x % n;
			};
			let text = '';
			let who = ''; // who wrote each letter of `text`: o(wn) or g(uest)
			const rule = new PhotoLeave({});
			const wrote = new Set<string>();
			let now = 0;
			let cut: { text: string; who: string } | null = null;
			for (let step = 0; step < 40; step++) {
				const own = rnd(2) === 0;
				const from = rnd(text.length + 1);
				const to = Math.min(text.length, from + (rnd(3) === 0 ? rnd(8) : 0));
				let insert = pieces[rnd(pieces.length)];
				let by = (own ? 'o' : 'g').repeat(insert.length);
				// Sometimes this person puts back what they took out last, letters of the guest included.
				const undo = own && !!cut && rnd(3) === 0;
				if (undo && cut) ({ text: insert, who: by } = cut);
				if (own && to > from) cut = { text: text.slice(from, to), who: who.slice(from, to) };
				rule.changed({ before: text, from, to, insert }, undo ? 'undo' : own ? 'self' : 'other', now);
				text = text.slice(0, from) + insert + text.slice(to);
				who = who.slice(0, from) + by + who.slice(to);
				for (const m of text.matchAll(/\basset:([a-z0-9][a-z0-9._-]*)/gi)) {
					const name = m[1].replace(/\.+$/, '');
					const at = m.index + 6;
					if (!who.slice(at, at + name.length).includes('g')) wrote.add(name);
					// The same name as one this person wrote, letter for letter: nothing in it is new to them.
					else if (wrote.has(name)) who = who.slice(0, at) + 'o'.repeat(name.length) + who.slice(at + name.length);
				}
				now += rnd(4000);
				for (const name of assetNamesIn(text)) {
					if (!rule.may(name, new Set(assetNamesIn(text)), now + SETTLE_MS)) continue;
					left++;
					expect(wrote.has(name), `seed ${seed}, step ${step}: ${name} in ${JSON.stringify(text)} by ${who}`).toBe(true);
				}
			}
		}
		expect(left).toBeGreaterThan(RUNS);
	});
});
