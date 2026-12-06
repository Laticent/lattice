/**
 * The step a Present move starts from, on the slide being shown.
 *
 * Two values could answer, and they disagree for a moment after every move:
 *   · `asked`: the step Present last ASKED this slide for (a number, an entry `{ enter }`, or null for rest);
 *   · `reported`: the step the frame last REPORTED painting (`walk.at`), which reaches Present a render AFTER the frame
 *     paints (DeckPreview paints, then calls onSteps, whose state update renders later).
 * Reading `reported` lost a press in that gap: the frame already showed step 1, the walk still said 0, and the press
 * asked for step 1 again (present-steps.spec, 1 run in 8 at 4 workers). So a numeric `asked` wins. It is clamped to the
 * walk, as the frame clamps what it paints: a step Present was asked for beyond this slide's count (a Live follow of a
 * presenter whose slide has more steps) would otherwise make a back press move between steps the frame never shows.
 * An entry or rest is not a step yet, so the frame's report answers then.
 */
export function stepFrom(asked: number | null | { enter: string }, walk: { count: number; at: number | null }): number | null {
	if (typeof asked === 'number') return Math.max(0, Math.min(walk.count, asked));
	return walk.at;
}
