// A Library delete with Undo (design/editorial.md §Studio buttons that commit), the same shape as a deck's
// (studio-store.ts `stageDeckDelete`): the record leaves the shelf at once and stays in its store until the Undo window
// ends. `stageShelfDelete` hides it, `restoreShelfDelete` brings it back, `takeShelfDelete` hands it to the purge.
// The staged rows are stored, so a tab closed inside the window still finishes the delete at the next boot
// (`purgeStagedShelf`, run at boot and again once the last window has ended), and nothing is left hidden but
// undeleted.

export type ShelfKind = 'media' | 'theme' | 'component' | 'finish' | 'scene' | 'plugin' | 'refdoc';
// `t`: when it was staged, so another tab's boot leaves a live Undo window alone.
type Staged = { kind: ShelfKind; id: string; t?: number };

export const SHELF_STAGED_LS = 'lattice-library-staged-deletes';

function load(): Staged[] {
	try {
		const raw = localStorage.getItem(SHELF_STAGED_LS);
		const list = raw ? (JSON.parse(raw) as unknown) : [];
		return Array.isArray(list) ? list.filter((s): s is Staged => !!s && typeof s.kind === 'string' && typeof s.id === 'string') : [];
	} catch {
		return [];
	}
}
function save(list: Staged[]): void {
	try {
		if (list.length) localStorage.setItem(SHELF_STAGED_LS, JSON.stringify(list));
		else localStorage.removeItem(SHELF_STAGED_LS);
	} catch {
		// Storage refused: the delete still waits out its window in this tab; only the boot purge is lost.
	}
}
const same = (a: Staged, kind: ShelfKind, id: string) => a.kind === kind && a.id === id;

/** Hide a record from the shelf and keep it for Undo. */
export function stageShelfDelete(kind: ShelfKind, id: string): void {
	save([...load().filter((s) => !same(s, kind, id)), { kind, id, t: Date.now() }]);
}
/** Bring a staged record back. False when it is no longer staged (the purge already took it). */
export function restoreShelfDelete(kind: ShelfKind, id: string): boolean {
	const list = load();
	if (!list.some((s) => same(s, kind, id))) return false;
	save(list.filter((s) => !same(s, kind, id)));
	return true;
}
/** Claim a staged record for the purge. False when Undo brought it back first, so it must not be deleted. */
export function takeShelfDelete(kind: ShelfKind, id: string): boolean {
	return restoreShelfDelete(kind, id);
}
/** The ids of one kind that are staged, to leave off the shelf. */
export function stagedShelfIds(kind: ShelfKind): Set<string> {
	return new Set(load().filter((s) => s.kind === kind).map((s) => s.id));
}
/** Every staged record, oldest first. */
export function stagedShelf(): Staged[] {
	return load();
}

/** Delete one record of `kind` from its store for good. The stores load on the call, off the Studio's startup path. */
export async function deleteShelfRecord(kind: ShelfKind, id: string): Promise<void> {
	if (kind === 'media') return (await import('./media-store')).deleteMedia(id);
	if (kind === 'theme') return (await import('./theme-library')).deleteStudioTheme(id);
	if (kind === 'component') return (await import('./component-library')).deleteStudioComponent(id);
	if (kind === 'finish') return (await import('./finish-library')).deleteStudioFinish(id);
	if (kind === 'scene') return (await import('./scene-library')).deleteStudioScene(id);
	if (kind === 'plugin') return (await import('./plugin-library')).deleteStudioPlugin(id);
	return (await import('./reference-doc-store')).deleteRefDoc(id);
}

/** Forget every staged delete: the Library was cleared, so there is nothing left to bring back. */
export function clearStagedShelf(): void {
	save([]);
}

/** A boot finishes the deletes whose Undo window closed with the tab. `minAgeMs` skips one staged more recently than
 *  that: another open tab may still be showing its Undo. Resolves how many went. */
export async function purgeStagedShelf(minAgeMs = 0): Promise<number> {
	let n = 0;
	const now = Date.now();
	for (const s of stagedShelf()) {
		if (minAgeMs && s.t && now - s.t < minAgeMs) continue;
		if (!takeShelfDelete(s.kind, s.id)) continue;
		try {
			await deleteShelfRecord(s.kind, s.id);
			n++;
		} catch {
			stageShelfDelete(s.kind, s.id); // try again at the next boot rather than leave it hidden for good
		}
	}
	return n;
}
