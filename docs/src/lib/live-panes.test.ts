import { expect, it } from 'vitest';
import { livePanes } from './live-panes';

const holding = (...names: string[]) => ({ hasTheme: (n: string) => names.includes(n) });

it.each([
	['a deck that may hold panes takes the pane base', holding('feybon:packed'), true, true],
	['a deck with none takes the plain base', holding(), false, false],
	['a deck with none takes the pane base when it is the only one held', holding('feybon:packed-panes'), false, true],
	['a deck with none keeps the plain base once it is held', holding('feybon:packed', 'feybon:packed-panes'), false, false],
	['with no engine yet, the deck alone decides', undefined, false, false],
] as const)('%s', (_name, engine, mayHold, want) => {
	expect(livePanes(engine, mayHold)).toBe(want);
});
