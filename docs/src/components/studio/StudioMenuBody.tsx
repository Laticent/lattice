// The tablet and desktop ☰ menu's body: the rows `studioMenu` names, in its groups (one list at every width;
// the phone drawer draws the same groups). Loaded on the first hover, focus or press of ☰, so none of it
// rides /studio/'s eager bundle (2026-12-12-studio-settings-ia.md §4).
//
// Show me DRILLS IN: the row swaps the menu's contents for the tours, with a Back row on top, the way the
// phone drawer's doors work. The last row is the footer: Settings, with a one-tap light / dark toggle at its
// end. The theme is chosen in Settings › Appearance. Not Radix side submenus: their code ships in the same
// eager chunk as the dropdown itself, so a lazy body could not take it off the critical path, and one
// pattern at every width is simpler than two.

import { ChevronLeft, ChevronRight, FileBox, Gauge, History, Keyboard, MonitorPlay, Moon, Play, Settings as SettingsCog, Share2, SlidersHorizontal, Sun, UsersRound } from 'lucide-react';
import * as React from 'react';
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { ChatIcon, FeedbackIcon, LensIcon } from './icons';
import { STUDIO_MENU_LABEL, type StudioMenuRowId, studioMenu } from './studio-menu';
import type { TourMeta } from './tours';
import { useWarmTours } from './tours/use-warm-tours';

type Level = 'index' | 'show-me';

const ICON: Partial<Record<StudioMenuRowId, React.ReactNode>> = {
	present: <Play className="size-4" />,
	share: <Share2 className="size-4" />,
	coach: <Gauge className="size-4" />,
	chat: <ChatIcon className="size-4" />,
	inspector: <SlidersHorizontal className="size-4" />,
	library: <FileBox className="size-4" />,
	lenses: <LensIcon className="size-4" />,
	history: <History className="size-4" />,
	live: <UsersRound className="size-4" />,
	'show-me': <MonitorPlay className="size-4" />,
	shortcuts: <Keyboard className="size-4" />,
	feedback: <FeedbackIcon className="size-4" />,
	settings: <SettingsCog className="size-4" />,
};

export interface StudioMenuBodyProps {
	width: 'tablet' | 'desktop';
	tours: readonly TourMeta[];
	/** Guided tours are offered and none is running. */
	toursOn: boolean;
	/** Each row's action, already wrapped to close the inline search first. */
	run: Partial<Record<StudioMenuRowId, () => void>>;
	/** A row's width class while its inline twin shows (Present and Share are inline from `md`). */
	twin: (id: StudioMenuRowId) => string | undefined;
	mode: 'light' | 'dark';
	onPickMode: (mode: 'light' | 'dark') => void;
	onStartTour: (id: string) => void;
	mac: boolean;
}

export function StudioMenuBody({ width, tours, toursOn, run, twin, mode, onPickMode, onStartTour, mac }: StudioMenuBodyProps) {
	const [level, setLevel] = React.useState<Level>('index');
	useWarmTours(level === 'show-me', tours);
	const top = React.useRef<HTMLSpanElement>(null);
	// A drill swaps every row out from under the focused one; hand focus to the new first row, or the
	// keyboard user is left on a node that no longer exists.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-runs on each drill on purpose; `level` changes the rows it focuses.
	React.useEffect(() => {
		const menu = top.current?.closest('[role="menu"]');
		menu?.querySelector<HTMLElement>('[role="menuitem"],[role="menuitemradio"]')?.focus();
	}, [level]);
	// `preventDefault` keeps the menu open: a drill is navigation inside it, not a choice.
	const enter = (l: Level) => (e: Event) => {
		e.preventDefault();
		setLevel(l);
	};
	const back = (
		<DropdownMenuItem onSelect={enter('index')} className="font-medium">
			<ChevronLeft className="size-4" />
			Back
		</DropdownMenuItem>
	);

	if (level === 'show-me') {
		// The desktop lists every tour; the tablet drops the two that need the desktop's own chrome.
		return (
			<>
				<span ref={top} hidden />
				{back}
				<DropdownMenuSeparator />
				{tours
					.filter((t) => width === 'desktop' || !t.desktopOnly)
					.map((t) => (
						<DropdownMenuItem key={t.id} data-tour={t.id} onSelect={() => onStartTour(t.id)} className="flex-col items-start gap-0.5 py-2">
							<span className="font-medium">{t.label}</span>
							<span className="text-[12px] text-muted-foreground">{t.description}</span>
						</DropdownMenuItem>
					))}
			</>
		);
	}

	const groups = studioMenu({ width, tours: toursOn });
	const door = (id: StudioMenuRowId, l: Level) => (
		<DropdownMenuItem key={id} onSelect={enter(l)} aria-haspopup="menu">
			{ICON[id]}
			<span className="flex-1">{STUDIO_MENU_LABEL[id]}</span>
			<ChevronRight className="size-4 text-muted-foreground" />
		</DropdownMenuItem>
	);
	const row = (id: StudioMenuRowId) => {
		if (id === 'show-me') return door(id, 'show-me');
		if (id === 'mode') return null; // drawn inside the footer row
		const act = run[id];
		if (!act) return null;
		return (
			<DropdownMenuItem key={id} onSelect={act} className={twin(id)}>
				{ICON[id]}
				{STUDIO_MENU_LABEL[id]}
				{id === 'settings' && <DropdownMenuShortcut>{mac ? '⌘,' : 'Ctrl+,'}</DropdownMenuShortcut>}
			</DropdownMenuItem>
		);
	};
	// The footer row: Settings fills it, the light / dark pair sits at its end. Each half is a menu item, so the
	// arrow keys walk Settings, Light, Dark in order; a mode pick keeps the menu open (the change shows at once).
	const pick = (m: 'light' | 'dark') => (e: Event) => {
		e.preventDefault();
		if (m !== mode) onPickMode(m);
	};
	const toggle = (m: 'light' | 'dark') => (
		<DropdownMenuItem key={m} role="menuitemradio" aria-checked={mode === m} aria-label={m === 'light' ? 'Light' : 'Dark'} data-demo={`mode-${m}`} onSelect={pick(m)} className={cn('justify-center px-2', mode === m && 'bg-[var(--accent-soft)] text-[var(--accent)]')}>
			{m === 'light' ? <Sun className="size-4" /> : <Moon className="size-4" />}
		</DropdownMenuItem>
	);
	const footer = (
		<div className="flex items-center gap-1">
			<div className="min-w-0 flex-1">{row('settings')}</div>
			<div className="flex shrink-0 items-center rounded-md border border-border">
				{toggle('light')}
				{toggle('dark')}
			</div>
		</div>
	);
	return (
		<>
			<span ref={top} hidden />
			{groups.map((g, i) => (
				<React.Fragment key={g.id}>
					{i > 0 && g.id !== 'here' && <DropdownMenuSeparator className={i === 1 && groups[0].id === 'here' ? twin('present') : undefined} />}
					{g.label && <DropdownMenuLabel>{g.label}</DropdownMenuLabel>}
					{g.id === 'footer' ? footer : g.rows.map(row)}
				</React.Fragment>
			))}
		</>
	);
}
