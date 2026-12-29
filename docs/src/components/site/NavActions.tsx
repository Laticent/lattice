import { Menu, MessageSquareHeart, Search } from 'lucide-react';
import * as React from 'react';
import { CommandMenu, GithubIcon, type NavLink } from '@/components/site/CommandMenu';
import { FeedbackSheet } from '@/components/site/FeedbackSheet';
import PaletteControls from '@/components/site/PaletteControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import {
	Sheet,
	SheetClose,
	SheetContent,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from '@/components/ui/sheet';
import { Tip } from '@/components/ui/tooltip';
import { useOverlayBack } from '@/lib/overlay-back';
import { useIsPhone } from '@/lib/use-breakpoint';

/**
 * The header's interactive right cluster — one island shared by every surface
 * (standalone routes + the Starlight docs zone), so the controls are byte-for-
 * byte identical site-wide:
 *
 *   • a search trigger (a pill ≥lg, an icon below) that opens the universal ⌘K
 *     command palette — the single findability surface everywhere;
 *   • the shared <PaletteControls> (theme <select> + light/dark toggle);
 *   • a GitHub link;
 *   • on standalone routes, the mobile hamburger → a Sheet carrying the full
 *     nav, grouped Open (the apps) / Browse (content, then the Libraries and
 *     Plugins hubs) in the same order the desktop bar uses. In the docs zone (`mobileMenu={false}`)
 *     Starlight owns the mobile menu (it also needs the page TOC), so we
 *     render only the cluster.
 *
 * The ⌘K / `/` shortcut and the open state live here.
 */
export default function NavActions({
	palettes,
	links,
	apps,
	content,
	githubUrl,
	searchIndexUrl,
	homeHref,
	mobileMenu = true,
}: {
	palettes: string[];
	links: NavLink[];
	apps: NavLink[];
	content: NavLink[];
	githubUrl: string;
	searchIndexUrl: string;
	homeHref: string;
	mobileMenu?: boolean;
}) {
	const [open, setOpen] = React.useState(false);
	const [sheet, setSheet] = React.useState(false);
	const [feedbackOpen, setFeedbackOpen] = React.useState(false);
	// Back closes this sheet instead of leaving the page (#1226 follow-up). Phone only.
	// Registering here is what makes the site's back behavior UNIFORM: `FeedbackSheet`
	// is a `PanelSheet` and so registered from the day the guard landed, while the raw
	// `Sheet`s around it did not — so back closed feedback but left the site from the
	// nav sheet underneath it. A mixed stack is worse than either rule applied evenly.
	const phone = useIsPhone();
	useOverlayBack(phone && sheet, React.useCallback(() => setSheet(false), []));

	React.useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				setOpen((v) => !v);
				return;
			}
			// "/" opens search too — but never while typing in a field.
			if (e.key === '/' && !isEditable(e.target)) {
				e.preventDefault();
				setOpen(true);
			}
		};
		document.addEventListener('keydown', onKey);
		return () => document.removeEventListener('keydown', onKey);
	}, []);

	return (
		<div className="flex items-center gap-1.5 sm:gap-2">
			{/* Search — pill from xl, icon below it. Both open the same palette.
			    The size steps sit one breakpoint later than they used to: the bar
			    now spells out Studio and Playground inline instead of hiding them
			    behind a "Tools" disclosure, and the ~144px the pill costs at lg is
			    what pays for them. The icon is the same control, not a lesser one. */}
			<Button
				type="button"
				variant="outline"
				onClick={() => setOpen(true)}
				aria-label="Search the docs, ⌘K"
				className="hidden h-8 w-44 justify-start gap-2 px-3 text-muted-foreground xl:inline-flex"
			>
				<Search className="size-4" />
				<span className="text-sm">Search the docs…</span>{' '}
				<Kbd className="ml-auto text-[10px]">⌘K</Kbd>
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="icon-sm"
				onClick={() => setOpen(true)}
				aria-label="Search the docs, ⌘K"
				className="xl:hidden"
			>
				<Search className="size-4" />
			</Button>

			<PaletteControls palettes={palettes} compact />

			<Tip label="Send feedback">
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					onClick={() => setFeedbackOpen(true)}
					aria-label="Send feedback"
					className="hidden lg:inline-flex"
				>
					<MessageSquareHeart className="size-4" />
				</Button>
			</Tip>

			<Button asChild variant="ghost" size="icon-sm" aria-label="GitHub repository" className="hidden lg:inline-flex">
				<a href={githubUrl} target="_blank" rel="noreferrer noopener">
					<GithubIcon className="size-4" />
				</a>
			</Button>

			{mobileMenu && (
				<Sheet open={sheet} onOpenChange={setSheet}>
					<SheetTrigger asChild>
						<Button type="button" variant="outline" size="icon-sm" aria-label="Menu" className="lg:hidden">
							<Menu className="size-4" />
						</Button>
					</SheetTrigger>
					{/* The right border is the phone's own side inset, clear: held sideways, the links and the Close button
					    (placed inside the border) stay out from under the camera cutout. It is 0 everywhere else. */}
					<SheetContent
						side="right"
						className="w-[calc(20rem+env(safe-area-inset-right,0px))] max-w-[85vw] gap-0 border-r-[length:env(safe-area-inset-right,0px)] border-r-transparent p-0"
					>
						<SheetHeader className="border-b">
							<SheetClose asChild>
								<a href={homeHref} className="flex items-center gap-2">
									<img src={`${homeHref}feybon-mark-min.svg`} alt="" width={26} height={26} />
									<SheetTitle className="font-display text-xl">Feybon</SheetTitle>
								</a>
							</SheetClose>
						</SheetHeader>
						<nav className="flex flex-col gap-5 overflow-y-auto p-4" aria-label="Site">
							{/* Apps first — the sheet mirrors the desktop bar's order, so the
							    Studio is the first thing a phone visitor sees here too. */}
							<SheetSection title="Open" items={apps} onNavigate={() => setSheet(false)} />
							<SheetSection title="Browse" items={content} onNavigate={() => setSheet(false)} />
							<div className="flex flex-col gap-3 border-t pt-4">
								<span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Palette</span>
								<PaletteControls palettes={palettes} />
							</div>
							<button
								type="button"
								onClick={() => { setSheet(false); setFeedbackOpen(true); }}
								className="flex items-center gap-2 border-t pt-4 text-left text-sm font-medium text-foreground hover:text-primary"
							>
								<MessageSquareHeart className="size-4" /> Send feedback
							</button>
							<a
								href={githubUrl}
								target="_blank"
								rel="noreferrer noopener"
								className="flex items-center gap-2 text-sm font-medium text-foreground hover:text-primary"
							>
								<GithubIcon className="size-4" /> GitHub
							</a>
						</nav>
					</SheetContent>
				</Sheet>
			)}

			<CommandMenu
				open={open}
				onOpenChange={setOpen}
				links={links}
				palettes={palettes}
				githubUrl={githubUrl}
				searchIndexUrl={searchIndexUrl}
			/>
			<FeedbackSheet open={feedbackOpen} onOpenChange={setFeedbackOpen} area="Docs site" />
		</div>
	);
}

function SheetSection({
	title,
	items,
	onNavigate,
}: {
	title: string;
	items: NavLink[];
	onNavigate: () => void;
}) {
	return (
		<div className="flex flex-col gap-1">
			<span className="px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</span>
			{items.map((l) => (
				// `group` + data-nav, not a bare text-* utility: `landing.css` styles bare
				// `a` UNLAYERED, which beats every @layer-ed Tailwind color utility, so the
				// intended ink here never applied and every row — current one included —
				// rendered --accent. On the current row that put --accent on the accent-soft
				// pill at 4.47:1. The paired unlayered rules live in landing.css beside the
				// button ones. `group` is what lets the description below react to the row's
				// own aria-current.
				<a
					key={l.href}
					href={l.href}
					onClick={onNavigate}
					aria-current={l.current ? 'page' : undefined}
					data-nav={l.current ? 'site-active' : 'site'}
					className="group flex flex-col rounded-md px-2 py-2 text-[15px] font-medium hover:bg-accent aria-[current=page]:bg-accent"
				>
					<span className="flex items-center gap-1.5">
						{l.label}
						{l.badge && (
							<Badge className="border-transparent bg-primary/15 px-1.5 py-0 text-[10px] font-semibold tracking-wide text-primary uppercase">
								{l.badge}
							</Badge>
						)}
					</span>
					{/* The description drops --text-muted on the CURRENT row. --text-muted is
					    gated AA on the canvas and on the card, and on neither of those is it
					    a problem — but the current row's ground is the accent-soft tint, and
					    measured across the shipped palettes --text-muted is sub-AA there on
					    33 of 36 palette x mode blocks (3.05:1 at worst; this row shipped at
					    3.80:1). --text-heading is the only ink that clears AA on that surface
					    in all 36, which is exactly what the bridge declares
					    --accent-foreground to be. Hierarchy is carried by size and weight
					    instead of by a second color. */}
					{l.desc && (
						<span className="text-xs font-normal text-muted-foreground group-aria-[current=page]:text-accent-foreground">
							{l.desc}
						</span>
					)}
				</a>
			))}
		</div>
	);
}

function isEditable(el: EventTarget | null): boolean {
	if (!(el instanceof HTMLElement)) return false;
	const tag = el.tagName;
	return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}
