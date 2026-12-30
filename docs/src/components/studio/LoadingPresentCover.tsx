import { Button } from '@/components/ui/button';

/** The cover over the Studio while Present is on its way: the app's (StudioShell) and, before the app runs, the loading
 *  screen's (studio.astro, early-press.ts). One markup, so the change from one to the other shows nothing.
 *  `quiet`: the page around it is already a live region.
 *
 *  The cover itself takes no action: a second tap on Present lands here, and it used to cancel the open it had started (an
 *  impatient double-tap on a slow phone; engineering/decisions/2026-08-23-studio-shell-decomposition.md §2). Cancel is a
 *  deliberate act: this button, in the middle, away from every door to Present, or Escape. It does not take focus, or a
 *  second Enter on Present would cancel the same way. */
export function LoadingPresentCover({ onCancel, quiet }: { onCancel?: () => void; quiet?: boolean }) {
	return (
		<div className="lx-ui fixed inset-0 z-[100] grid place-items-center bg-background text-[13px] text-muted-foreground">
			<div className="flex flex-col items-center gap-3">
				<span role={quiet ? undefined : 'status'}>Loading Present…</span>
				<Button type="button" variant="outline" size="sm" className="pointer-coarse:min-h-11 pointer-coarse:px-5" onClick={onCancel} aria-label="Cancel opening Present">
					Cancel
				</Button>
			</div>
		</div>
	);
}
