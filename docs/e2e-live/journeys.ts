// The one list of core journeys (owner's plan, 2026-12-14). Ranked by judgment: we have no usage
// data. Each run takes its share from here, so the list lives in one place:
//   live check   — the `live` subset, after each deploy and daily (e2e-live/live-site.spec.ts). Built.
//   merge queue  — all 13, plus the work-loss invariants. Planned (studio-watch PR2).
//   weekly devices — the `devices` subset on iOS Simulator Safari and Windows Edge. Planned (studio-watch PR4).
export const JOURNEYS = [
	{ id: 1, name: 'open the Studio, it loads', live: true, devices: true },
	{ id: 2, name: 'create a deck, type, text survives reload', live: true, devices: true },
	{ id: 3, name: 'edit, undo, redo', live: false, devices: true },
	{ id: 4, name: 'switch, rename, delete decks without losing text', live: false, devices: true },
	{ id: 5, name: 'two tabs, full storage, closed tab', live: false, devices: true },
	{ id: 6, name: 'change theme or layout', live: true, devices: false },
	{ id: 7, name: 'import a picture or a deck', live: false, devices: true },
	{ id: 8, name: 'export a PDF', live: true, devices: true },
	{ id: 9, name: 'present (keys, touch)', live: false, devices: true },
	{ id: 10, name: 'Library: apply a layout or image', live: false, devices: false },
	{ id: 11, name: 'chat: apply a change (fake model)', live: false, devices: false },
	{ id: 12, name: 'share or Live session', live: false, devices: false },
	{ id: 13, name: 'works offline after first load', live: true, devices: false },
] as const;

export const journey = (id: number): string => {
	const j = JOURNEYS.find((x) => x.id === id);
	if (!j) throw new Error(`no journey ${id}`);
	return `J${j.id} ${j.name}`;
};
