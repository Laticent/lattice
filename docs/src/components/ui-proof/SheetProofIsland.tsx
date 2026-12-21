import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

/**
 * A plain kit bottom sheet with one text field, and nothing from the Studio's panel around it. The Studio's own
 * panel lifts itself above the keyboard (`panel.tsx`), so tapping a Studio field cannot show whether the kit's
 * `SheetContent` does it alone. This page is the real-device check for that claim (#4421): on an iPhone, open the
 * sheet and tap the field; the field and the button stay above the keyboard. Mounted only on the unlinked, noindex
 * /proto/sheet/ route.
 */
export default function SheetProofIsland() {
	return (
		<div className="flex flex-col items-start gap-4 font-sans">
			<p className="text-sm text-muted-foreground">A plain kit bottom sheet with one field.</p>
			<Sheet>
				<SheetTrigger asChild>
					<Button data-proof="open-sheet">Open the sheet</Button>
				</SheetTrigger>
				<SheetContent side="bottom" data-proof="sheet">
					<SheetHeader>
						<SheetTitle>New note</SheetTitle>
						<SheetDescription>Tap the field. It should stay above the keyboard.</SheetDescription>
					</SheetHeader>
					<div className="flex flex-col gap-2 px-4">
						<Label htmlFor="proof-note">Note</Label>
						<Input id="proof-note" data-proof="field" placeholder="Type here" />
					</div>
					<SheetFooter>
						<Button>Save</Button>
					</SheetFooter>
				</SheetContent>
			</Sheet>
		</div>
	);
}
