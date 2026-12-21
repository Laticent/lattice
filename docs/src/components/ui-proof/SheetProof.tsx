import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

/**
 * The kit's two phone surfaces with a text field, and nothing from the Studio's panel around them, so the kit's own boxes
 * are what is measured (docs/e2e/sheet-phone-fit.spec.ts, #4421; the owner checks the same page on a real iPhone):
 *   - a bottom DRAWER (`sheet`, side bottom): full width, riding the keyboard, standing on the visible bottom at rest;
 *   - a DIALOG: a card centered in the visible area, keyboard up or down.
 * `?tall` adds rows to the drawer, so its height cap and its scroll show; `?nofocus` opens it with no field focused (each
 * otherwise focuses its field when it opens, as every kit sheet and dialog does: Radix moves focus into it).
 *
 * THE READOUT, a line inside each, prints what it is placed from and where it landed, so a screenshot from a real iPhone
 * carries Safari's own numbers (the iOS Simulator cannot raise a keyboard): the layout height, the visible area
 * (`visualViewport`), the page scroll, `--kb`, and the box's room above, below and at each side of what is visible.
 */
const ROWS = Array.from({ length: 40 }, (_, i) => `Row ${i + 1}`);

function Readout({ of }: { of: 'sheet' | 'dialog' }) {
	const [text, setText] = React.useState('');
	React.useEffect(() => {
		let raf = 0;
		const read = () => {
			const vv = window.visualViewport;
			const top = vv ? vv.offsetTop : 0;
			const h = vv ? vv.height : window.innerHeight;
			const box = document.querySelector(`[data-proof=${of}]`)?.getBoundingClientRect();
			const kb = getComputedStyle(document.documentElement).getPropertyValue('--kb').trim() || '0px';
			const r = (n: number) => Math.round(n);
			const where = box
				? ` · ${of} ${r(box.top)}–${r(box.bottom)} · room top ${r(box.top - top)} bottom ${r(top + h - box.bottom)} left ${r(box.left)} right ${r(window.innerWidth - box.right)}`
				: '';
			setText(`layout ${window.innerWidth}×${window.innerHeight} · visible ${r(h)} from ${r(top)} · scroll ${r(window.scrollY)} · kb ${kb}${where} · focus ${document.activeElement?.id || 'none'}`);
			raf = requestAnimationFrame(read);
		};
		read();
		return () => cancelAnimationFrame(raf);
	}, [of]);
	return (
		<output data-proof="readout" className="block font-mono text-xs text-muted-foreground">
			{text}
		</output>
	);
}

export default function SheetProof() {
	const query = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
	const tall = query?.has('tall') ?? false;
	const noFocus = query?.has('nofocus') ?? false;
	// Set once React has hydrated the page: a tap on the server-rendered buttons before then opens nothing.
	const [ready, setReady] = React.useState(false);
	React.useEffect(() => setReady(true), []);
	return (
		<div className="flex flex-wrap gap-3">
			<Sheet>
				<SheetTrigger asChild>
					<Button data-proof="open-sheet" data-ready={ready || undefined}>
						Open the drawer
					</Button>
				</SheetTrigger>
				<SheetContent side="bottom" data-proof="sheet" onOpenAutoFocus={noFocus ? (e) => e.preventDefault() : undefined}>
					<SheetHeader>
						<SheetTitle>Search notes</SheetTitle>
						<SheetDescription>A drawer: it rides the keyboard and stays full width.</SheetDescription>
					</SheetHeader>
					<div className="px-4">
						<Readout of="sheet" />
					</div>
					{tall && (
						<div className="flex flex-col gap-2 px-4">
							{ROWS.map((row) => (
								<p key={row}>{row}</p>
							))}
						</div>
					)}
					<div className="flex flex-col gap-2 px-4">
						<Label htmlFor="proof-note">Search</Label>
						<Input id="proof-note" data-proof="field" placeholder="Type here" />
					</div>
				</SheetContent>
			</Sheet>
			<Dialog>
				<DialogTrigger asChild>
					<Button variant="outline" data-proof="open-dialog" data-ready={ready || undefined}>
						Open the dialog
					</Button>
				</DialogTrigger>
				<DialogContent data-proof="dialog">
					<DialogHeader>
						<DialogTitle>New note</DialogTitle>
						<DialogDescription>A dialog: it stays a card in the middle of what you can see.</DialogDescription>
					</DialogHeader>
					<Readout of="dialog" />
					<div className="flex flex-col gap-2">
						<Label htmlFor="proof-dialog-note">Note</Label>
						<Input id="proof-dialog-note" data-proof="dialog-field" placeholder="Type here" />
					</div>
				</DialogContent>
			</Dialog>
		</div>
	);
}
