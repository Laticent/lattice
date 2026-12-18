// THE TITLE WRITER, loaded on the first Done: the source editor's `title-missing` card and Compose's title row write a
// confirmed title through ./slide-title-edit.mjs. It is not in the lint core, which every Studio open loads, so
// that core is about 1 KB gzipped lighter (#4071); a person pays one small request the first time they press Done.

type TitleWriter = typeof import('./slide-title-edit.mjs');

let loading: Promise<TitleWriter | null> | null = null;

/** The writer module, or null when it failed to load (the next Done tries again). */
export function loadTitleWriter(): Promise<TitleWriter | null> {
	loading ??= import('./slide-title-edit.mjs').catch(() => {
		loading = null;
		return null;
	});
	return loading;
}
