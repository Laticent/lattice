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
 */
const ROWS = Array.from({ length: 40 }, (_, i) => `Row ${i + 1}`);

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
