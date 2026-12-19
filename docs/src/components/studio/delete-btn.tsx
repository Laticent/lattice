import { Trash2 } from 'lucide-react';
import * as React from 'react';

// The delete buttons, in their own module so the Workspace sheet does not pull the whole Library onto the Studio's
// startup path (HARD RULE #15: one delete affordance). `TrashBtn` is the one-tap delete the Library uses, whose Undo is
// on the toast. `DeleteBtn` is the two-tap delete the Workspace sheet's Data tab still uses for what cannot be undone:
// first tap arms, second confirms.
//
// Owns its own un-arm behavior rather than leaning on each caller to remember
// it: a "Sure?" left alone is a footgun waiting for an accidental later click
// to land as a real delete. It reverts on whichever comes first — ~3s of
// inactivity (matching StudioShell's RailOp slide-toolbar delete) or a
// pointerdown anywhere outside this button, captured at the document level so
// another component's stopPropagation can't swallow it first.
/** How long an armed two-tap control waits for its second tap before it disarms (StudioShell's RailOp delete too). */
export const DISARM_MS = 3000;

/**
 * Disarm an armed two-tap control after `DISARM_MS` of no second tap. One timer for every armed control (DeleteBtn,
 * Foundry's close and Fields), so a red "are you sure" never waits indefinitely for a stray click (#15).
 */
export function useDisarmAfter(armed: boolean, disarm: () => void): void {
	React.useEffect(() => {
		if (!armed) return;
		const timer = setTimeout(disarm, DISARM_MS);
		return () => clearTimeout(timer);
	}, [armed, disarm]);
}

export function DeleteBtn({ armed, onArm, onConfirm, onCancel, label, labelClass }: { armed: boolean; onArm: () => void; onConfirm: () => void; onCancel: () => void; label: string;
	/** Classes for the armed button's "Sure?" word. Defaults to always-visible.
	 *
	 *  It is a PROP rather than a container query baked in here because this button is
	 *  shared — `WorkspaceSheet` renders it outside any size container, where a bare
	 *  `@[…]` would never match and would leave the confirm permanently wordless. */
	labelClass?: string }) {
	const ref = React.useRef<HTMLButtonElement>(null);
	useDisarmAfter(armed, onCancel);
	React.useEffect(() => {
		if (!armed) return;
		const onPointerDown = (e: PointerEvent) => {
			if (!ref.current?.contains(e.target as Node)) onCancel();
		};
		document.addEventListener('pointerdown', onPointerDown, true);
		return () => document.removeEventListener('pointerdown', onPointerDown, true);
	}, [armed, onCancel]);
	return armed ? (
		// Esc cancels an armed delete and owns the key: a pane closes on Esc when focus is inside it
		// (2026-11-15-one-side-pane.md), and the innermost thing must take Esc first, as a tooltip or menu does.
		// stopPropagation as well as preventDefault, because the shell's older Esc branch (clearing a transient Craft
		// reveal, which closes a pane summoned from the palette) does not check defaultPrevented (checker, 2026-11-15).
		// Radix sheets listen on document in the capture phase, before this, so they close on Esc as before.
		// Before this PR, Esc here did nothing and only the 3s timer disarmed it.
		<button ref={ref} type="button" onClick={onConfirm} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); } }} aria-label={`Confirm delete ${label}`} className="flex items-center gap-1 rounded-lg border border-[color-mix(in_srgb,var(--fail,#c0392b)_40%,transparent)] bg-[color-mix(in_srgb,var(--fail,#c0392b)_12%,transparent)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--fail,#c0392b)]"><Trash2 className="size-3.5" /><span className={labelClass}>Sure?</span></button>
	) : (
		<TrashBtn onClick={onArm} label={label} />
	);
}

/** The one-tap delete: the Library's, whose Undo is on the toast (design/editorial.md §Studio buttons that commit). The
 *  two-tap `DeleteBtn` above shows it at rest. */
export function TrashBtn({ onClick, label }: { onClick: () => void; label: string }) {
	return <button type="button" onClick={onClick} aria-label={`Delete ${label}`} className="grid place-items-center rounded-lg border border-border bg-card px-2.5 py-1.5 text-muted-foreground hover:text-[var(--fail,#c0392b)]"><Trash2 className="size-3.5" /></button>;
}
