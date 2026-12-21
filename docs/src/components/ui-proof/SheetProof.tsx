import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

/**
 * A plain kit bottom sheet with one text field as its last row, and nothing from the Studio's panel around it, so the
 * kit's own box is what is measured: sized for the phone, above the keyboard, with room at its edges
 * (docs/e2e/sheet-phone-fit.spec.ts, #4421). `?tall` adds rows, so the sheet's height cap and its scroll show.
 * The sheet focuses its field when it opens, as every kit sheet does (Radix moves focus into the dialog).
 *
 * THE READOUT, a line inside the sheet, prints what the sheet is placed from and where it landed, so a
 * screenshot from a real iPhone carries Safari's own numbers (the iOS Simulator cannot raise a keyboard): the layout
 * height, the visible area (`visualViewport`), the page scroll, `--kb`, and the sheet's room above, below and at each side
 * of what is visible.
 */
const ROWS = Array.from({ length: 40 }, (_, i) => `Row ${i + 1}`);

function Readout() {
	const [text, setText] = React.useState('');
	React.useEffect(() => {
		let raf = 0;
		const read = () => {
			const vv = window.visualViewport;
			const top = vv ? vv.offsetTop : 0;
			const h = vv ? vv.height : window.innerHeight;
			const sheet = document.querySelector('[data-proof=sheet]')?.getBoundingClientRect();
			const kb = getComputedStyle(document.documentElement).getPropertyValue('--kb').trim() || '0px';
			const r = (n: number) => Math.round(n);
			const where = sheet
				? ` · sheet ${r(sheet.top)}–${r(sheet.bottom)} · room top ${r(sheet.top - top)} bottom ${r(top + h - sheet.bottom)} left ${r(sheet.left)} right ${r(window.innerWidth - sheet.right)}`
				: ' · sheet closed';
			setText(`layout ${window.innerWidth}×${window.innerHeight} · visible ${r(h)} from ${r(top)} · scroll ${r(window.scrollY)} · kb ${kb}${where} · focus ${document.activeElement?.id || 'none'}`);
			raf = requestAnimationFrame(read);
		};
		read();
		return () => cancelAnimationFrame(raf);
	}, []);
	return (
		<output data-proof="readout" className="block px-4 font-mono text-xs text-muted-foreground">
			{text}
		</output>
	);
}

export default function SheetProof() {
	const query = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
	const tall = query?.has('tall') ?? false;
	// `?nofocus` opens the sheet with no field focused, so the cap that holds when nothing is typed is what shows.
	const noFocus = query?.has('nofocus') ?? false;
	// Set once React has hydrated the page: a tap on the server-rendered button before then opens nothing.
	const [ready, setReady] = React.useState(false);
	React.useEffect(() => setReady(true), []);
	return (
		<Sheet>
			<SheetTrigger asChild>
				<Button data-proof="open-sheet" data-ready={ready || undefined}>Open the sheet</Button>
			</SheetTrigger>
			<SheetContent side="bottom" data-proof="sheet" onOpenAutoFocus={noFocus ? (e) => e.preventDefault() : undefined}>
				<SheetHeader>
					<SheetTitle>New note</SheetTitle>
					<SheetDescription>Tap the field. It should stay above the keyboard.</SheetDescription>
				</SheetHeader>
				<Readout />
				{tall && (
					<div className="flex flex-col gap-2 px-4">
						{ROWS.map((row) => (
							<p key={row}>{row}</p>
						))}
					</div>
				)}
				<div className="flex flex-col gap-2 px-4">
					<Label htmlFor="proof-note">Note</Label>
					<Input id="proof-note" data-proof="field" placeholder="Type here" />
				</div>
			</SheetContent>
		</Sheet>
	);
}
