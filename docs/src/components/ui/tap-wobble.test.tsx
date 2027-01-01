import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { TAP_WOBBLE } from '@/components/ui/tap-wobble';

// Safari on an iPhone sends no click after a touchmove somebody stopped (tap-wobble.ts), and no other browser shows that.
// So these read the thing itself: is the move stopped?

const touches = (x: number, y: number, fingers: number) => Array.from({ length: fingers }, (_, i) => ({ identifier: i, clientX: x + i * 50, clientY: y }));
/** One touch on `el` through these places; for each move, whether it was stopped. */
function moves(el: Element, places: [number, number][], fingers = 1): boolean[] {
	// jsdom puts the selection in a button that takes focus, which no browser does, and the lock lets a selection be dragged.
	getSelection()?.removeAllRanges();
	fireEvent.touchStart(el, { touches: touches(100, 100, fingers), changedTouches: touches(100, 100, fingers) });
	// fireEvent answers false when the event's default was prevented.
	const stopped = places.map(([dx, dy]) => !fireEvent.touchMove(el, { touches: touches(100 + dx, 100 + dy, fingers), changedTouches: touches(100 + dx, 100 + dy, fingers) }));
	fireEvent.touchEnd(el, { touches: [], changedTouches: touches(100, 100, 1) });
	return stopped;
}

const shown: [string, ReactNode][] = [
	['a sheet', <Sheet key="s" open><SheetContent side="bottom"><SheetTitle>T</SheetTitle><button type="button">Press me</button></SheetContent></Sheet>],
	['a dialog', <Dialog key="d" open><DialogContent><DialogTitle>T</DialogTitle><button type="button">Press me</button></DialogContent></Dialog>],
	['a menu', <DropdownMenu key="m" open><DropdownMenuTrigger>Open</DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem>Press me</DropdownMenuItem></DropdownMenuContent></DropdownMenu>],
	['a select', <Select key="l" open value="a"><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="a">A</SelectItem><SelectItem value="b">Press me</SelectItem></SelectContent></Select>],
	['a panel opened from a sheet', <Sheet key="p" open><SheetContent side="bottom"><SheetTitle>T</SheetTitle><Popover open><PopoverTrigger>Open</PopoverTrigger><PopoverContent><button type="button">Press me</button></PopoverContent></Popover></SheetContent></Sheet>],
];

describe('a tap that wobbles', () => {
	afterEach(cleanup);
	it.each(shown)('in %s its move is left alone, and a drag is still stopped', (_, ui) => {
		render(ui);
		const el = screen.getByText('Press me');
		expect(document.body.hasAttribute('data-scroll-locked')).toBe(true);
		expect(moves(el, [[0, 0], [1, 1], [0, TAP_WOBBLE]])).toEqual([false, false, false]);
		expect(moves(el, [[0, TAP_WOBBLE + 1], [0, 60]])).toEqual([true, true]);
	});
	it('a drag that comes back to where it began is not a tap again', () => {
		render(shown[0][1]);
		expect(moves(screen.getByText('Press me'), [[0, 2], [0, 40], [0, 2]])).toEqual([false, true, true]);
	});
	it('with no lock in place nothing is kept from the page', () => {
		const seen: string[] = [];
		const hear = () => seen.push('move');
		document.addEventListener('touchmove', hear);
		render(<button type="button">Press me</button>);
		moves(screen.getByText('Press me'), [[0, 2]]);
		document.removeEventListener('touchmove', hear);
		expect(seen).toEqual(['move']);
	});
});
