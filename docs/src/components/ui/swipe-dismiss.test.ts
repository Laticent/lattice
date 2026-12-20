import { describe, expect, it } from 'vitest';
import { DISMISS_SHARE, DISMISS_VELOCITY, settleMs, swipeDecision } from '@/components/ui/swipe-dismiss';

// engineering/motion.md rule 10: a release closes past 40% of the sheet's height or above 0.11 px/ms, else it settles.
describe('swipeDecision', () => {
	const h = 800;
	it('closes past 40% of the height, however slow', () => {
		expect(swipeDecision(h * DISMISS_SHARE, h, 0)).toBe('dismiss');
		expect(swipeDecision(h * DISMISS_SHARE - 1, h, 0)).toBe('settle');
	});
	it('closes on a fast flick, however short', () => {
		expect(swipeDecision(20, h, DISMISS_VELOCITY + 0.01)).toBe('dismiss');
		expect(swipeDecision(20, h, DISMISS_VELOCITY)).toBe('settle');
	});
	it('never closes on a drag that ended above where it started', () => {
		expect(swipeDecision(0, h, 5)).toBe('settle');
		expect(swipeDecision(-30, h, 5)).toBe('settle');
	});
});

describe('settleMs', () => {
	it('runs the remaining distance at the release speed', () => {
		expect(settleMs(200, 1, 400)).toBe(200);
	});
	it('holds between 120 ms and the sheet’s own time', () => {
		expect(settleMs(10, 5, 400)).toBe(120);
		expect(settleMs(900, 0.5, 300)).toBe(300);
	});
	it('takes the sheet’s own time when the finger had stopped', () => {
		expect(settleMs(300, 0, 400)).toBe(400);
		expect(settleMs(300, -0.2, 400)).toBe(400);
	});
});
