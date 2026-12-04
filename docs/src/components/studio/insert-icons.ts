// The Insert menu's icons, by the name a plugin's manifest gives (`insert.icon`, spec/LPM.md §3.3, 0.14-draft).
//
// A plugin names a shape from the Studio's drawn icon set (lucide), never a typed glyph (HARD RULE #29); this table is the
// one place that name becomes a component. It is keyed by ICON name, not by plugin, so a new plugin that picks a shape
// already here needs no Studio change. insert-icons.test.ts fails when a manifest names a shape this table lacks.
import { Atom, Braces, ChartLine, CircleCheck, GitFork, LineChart, Puzzle, Tag, UserRound } from 'lucide-react';
import type * as React from 'react';

type Icon = React.ComponentType<{ 'aria-hidden'?: boolean | 'true' | 'false' }>;

export const INSERT_ICONS: Readonly<Record<string, Icon>> = Object.freeze({
	atom: Atom,
	braces: Braces,
	'chart-line': ChartLine,
	'circle-check': CircleCheck,
	'git-fork': GitFork,
	'line-chart': LineChart,
	tag: Tag,
	'user-round': UserRound,
});

/** The component for an icon name; a name the table lacks draws the generic plugin mark rather than nothing. */
export const insertIcon = (name: string | undefined): Icon => (name && Object.hasOwn(INSERT_ICONS, name) ? INSERT_ICONS[name] : Puzzle);
