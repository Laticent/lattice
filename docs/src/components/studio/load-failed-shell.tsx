import type * as React from 'react';
import { PanelBody, PanelHeader, PanelSheet } from '@/components/ui/panel';
import { useBreakpoint } from '@/lib/use-breakpoint';

// Kept out of panel-shells.tsx on purpose: the ⌘K palette's always-mounted part imports this, and it ships on
// routes beyond the Studio (Playground, components), where panel-shells' Studio stores would cost bytes.

/**
 * Where a lazy panel that draws nothing while it loads (the ⌘K palette, the phone's Menu, the crash
 * report) shows a FAILED load. Without it a rejected chunk left the tap doing nothing, with no word
 * why (#3645 review). It renders only with the error card `PanelLoader` passes in, so a healthy
 * load still draws nothing.
 */
export function LoadFailedShell({ open, onOpenChange, title, children }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; children?: React.ReactNode }) {
	const phone = useBreakpoint() === 'mobile';
	if (!children) return null;
	return (
		<PanelSheet open={open} onOpenChange={onOpenChange} width="sm" phone={phone}>
			<PanelHeader title={title} />
			<PanelBody>{children}</PanelBody>
		</PanelSheet>
	);
}
