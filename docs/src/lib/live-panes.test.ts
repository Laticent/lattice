import { beforeEach, expect, it } from 'vitest';
import { __resetStandInsForTest, livePanes, standsIn } from './live-panes';

const holding = (...names: string[]) => ({ hasTheme: (n: string) => names.includes(n) });
const PLAIN = 'feybon:packed';
const PANE = 'feybon:packed-panes';
beforeEach(__resetStandInsForTest);

it.each([
	['a deck that may hold panes takes the pane base', holding(PLAIN), true, true],
	['a deck with none takes the plain base', holding(), false, false],
	['a deck with none takes the pane base when it is the only one held', holding(PANE), false, true],
	['a deck with none takes the plain base once it is held', holding(PLAIN, PANE), false, false],
	['with no engine yet, the deck alone decides', undefined, false, false],
] as const)('%s', (_name, engine, mayHold, want) => {
	expect(livePanes(engine, mayHold, 'indaco')).toBe(want);
});

it('asks for the plain base from the second palette on, once per palette', () => {
	expect(['cuoio', 'cuoio', 'indaco', 'indaco', 'cuoio', 'laguna'].map(standsIn)).toEqual([false, false, true, false, false, true]);
});

it('keeps a palette on the pane base it was drawn from, so the plain one arriving swaps no sheet', () => {
	standsIn('indaco');
	expect(livePanes(holding(PLAIN, PANE), false, 'indaco')).toBe(true);
	expect(livePanes(holding(PLAIN, PANE), false, 'laguna')).toBe(false);
	// An engine that no longer holds the pane base cannot draw from it.
	expect(livePanes(holding(PLAIN), false, 'indaco')).toBe(false);
});

it('forgets the oldest once more are drawn than ship, so edits to a saved theme never pile up', () => {
	for (let i = 0; i < 30; i++) standsIn(`:root{--e:${i}}`);
	const drawn = (i: number) => livePanes(holding(PLAIN, PANE), false, `:root{--e:${i}}`);
	expect([drawn(5), drawn(6), drawn(29)]).toEqual([false, true, true]);
});
