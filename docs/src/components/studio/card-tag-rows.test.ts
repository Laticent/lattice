// @vitest-environment node
// Every word of every `card-tag:` axis has a human label in the Studio's Tag rows. Without one the
// picker shows the raw register word (`accent` read "accent" when the word was added, PR #3953).
import { describe, expect, it } from 'vitest';
import { cardTagOptionLabel } from './card-tag-rows';
import { CARD_TAG_AXES, type CardTagAxis } from './deck-axes';

describe('card tag rows label every register word', () => {
	for (const axis of Object.keys(CARD_TAG_AXES) as CardTagAxis[]) {
		it(`${axis}: ${CARD_TAG_AXES[axis].join(', ')}`, () => {
			for (const word of CARD_TAG_AXES[axis]) expect(cardTagOptionLabel(word), `${axis} "${word}" has no label`).not.toBe(word);
		});
	}
});
