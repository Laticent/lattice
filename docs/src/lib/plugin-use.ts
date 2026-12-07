// WHICH PLUGINS A DECK USES, asked of the plugins themselves (spec/LPM.md §3.5): each plugin's own `detect`, or, for a
// surface deciding what to DOWNLOAD, its `usedOutsideCode` query, through lib/plugins/detect.generated.mjs. A caller
// hands the plugin names it cares about (read from a table: the plugins with a browser library, or with fonts), so no
// surface names a plugin and none imports a plugin's folder.
import { DETECT, QUERIES } from '../../../lib/plugins/detect.generated.mjs';

type Detector = (src: string) => boolean;
const detectors = DETECT as unknown as Record<string, Detector | undefined>;
const outsideCode = (QUERIES as unknown as Record<string, Record<string, Detector> | undefined>).usedOutsideCode ?? {};

/**
 * The plugins among `plugins` that `source` uses. `outsideCode`: only use outside code, for a download decision (a deck
 * that WRITES ABOUT the syntax in a code span renders none of it); a plugin that answers no such query falls back to its
 * `detect`, which errs toward yes.
 */
export function pluginsUsed(source: string, plugins: readonly string[], { outsideCode: strict = false }: { outsideCode?: boolean } = {}): string[] {
	if (!source) return [];
	return plugins.filter((p) => {
		const ask = (strict ? outsideCode[p] : undefined) ?? detectors[p];
		return typeof ask === 'function' && ask(source);
	});
}
