import { Button } from '@/components/ui/button';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Toolbar } from '@/components/ui/toolbar';

/**
 * The Studio half of the control parity check (docs/e2e/control-parity.spec.ts, lib/ui/README.md).
 * Mounts the REAL ui/ components (Button, DropdownMenu on Radix, Toolbar) on the surfaces they sit
 * on in the player, so a screenshot of each can be pixel-compared with the exported player's twin.
 * The spec copies each player button's own icon and label into the matching Studio button before
 * it shoots, so both sides draw the same glyphs. The spec focuses one button and walks the menu from the
 * keyboard, so the focus ring and the highlighted row are compared too. The second menu is the twin of the player's
 * View picker in a --lenses file (#4063): a label with the deck title, then one radio row per view, the first checked;
 * the spec opens the real one in the exported file. Mounted only on the unlinked, noindex /proto/controls/ route.
 */
const onAlt = { background: 'var(--bg-alt)', color: 'var(--text-body)', display: 'inline-flex', padding: 12 } as const;
const onBg = { background: 'var(--bg)', color: 'var(--text-body)', display: 'inline-flex', padding: 12 } as const;

export default function ControlsProofIsland() {
	return (
		<div className="flex flex-col items-start gap-6 font-sans">
			<div style={onAlt}>
				<Button data-proof="button-ghost" variant="ghost" size="sm">
					Read · Slides
				</Button>
			</div>
			<div style={onAlt}>
				<Button data-proof="button-pressed" variant="default" size="sm" aria-pressed="true">
					Present
				</Button>
			</div>
			<div style={onBg}>
				<Button data-proof="button-outline" variant="outline" size="icon-sm" aria-label="Speaker notes" />
			</div>
			<div style={onAlt}>
				<Button data-proof="button-focus" variant="ghost" size="sm">
					Read · Slides
				</Button>
			</div>
			<div style={{ ...onBg, width: 480, display: 'block' }}>
				<Toolbar data-proof="toolbar">
					<Button variant="ghost" size="sm">Present</Button>
					<Button variant="ghost" size="sm">Read · Slides</Button>
				</Toolbar>
			</div>
			<div style={{ ...onBg, height: 220, gap: 160, alignItems: 'flex-start' }}>
				<DropdownMenu modal={false}>
					<DropdownMenuTrigger asChild>
						<Button variant="outline" size="sm">View</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent data-proof="menu" side="bottom" align="start" sideOffset={8} onCloseAutoFocus={(e) => e.preventDefault()}>
						<DropdownMenuItem>Present</DropdownMenuItem>
						<DropdownMenuItem>Read · Slides</DropdownMenuItem>
						<DropdownMenuItem disabled>Read · Article</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
				<DropdownMenu modal={false}>
					<DropdownMenuTrigger asChild>
						<Button variant="outline" size="sm" data-proof-trigger="view-menu">
							Lens
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent data-proof="view-menu" side="bottom" align="start" sideOffset={8} onCloseAutoFocus={(e) => e.preventDefault()}>
						<DropdownMenuLabel inset>Send the board only its slides.</DropdownMenuLabel>
						<DropdownMenuRadioGroup value="full">
							<DropdownMenuRadioItem value="full">Full deck</DropdownMenuRadioItem>
							<DropdownMenuRadioItem value="board">For the board</DropdownMenuRadioItem>
						</DropdownMenuRadioGroup>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		</div>
	);
}
