// The memo's slide, as data: its headline and its six lines. One list feeds the hero's sketch
// (HeroWalkthrough.tsx) and the Thursday scene's real slides (room-decks.ts `DESIGN_LAYOUTS`),
// so the drawing and the engine's slides cannot disagree. design-slides.test.ts pins the sum
// (12.0 + 3.1 + 0.8 − 1.2 − 0.1 = 14.6, 22% growth); DesignDemo.test.tsx pins that the memo's prose
// (sections.tsx `MemoToSlide`) names every figure. Every figure is illustrative.

/** The headline the assistant sharpens in the hero, and every layout of the slide carries. */
export const MEMO_TITLE = 'Revenue grew 22%, led by new customers.';

/** [label, value] in walk order. The sign is the waterfall's syntax: a bare value is a level. */
export const MEMO_LINES: [string, string][] = [
	['Last year', '$12.0M'],
	['New customers', '+$3.1M'],
	['Price', '+$0.8M'],
	['Churn', '−$1.2M'],
	['Currency', '−$0.1M'],
	['This year', '$14.6M'],
];
