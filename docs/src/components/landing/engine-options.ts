import * as React from 'react';
import type { SingleSlideOptions } from '@/playground/single-slide-render';

/** The part of `<DeckPreview options>` that says where a live slide's code and theme are. */
export type EngineOptions = Pick<SingleSlideOptions, 'themeBase' | 'runtimeUrl' | 'engineUrl' | 'dagreUrl'>;

/** The same four as the home page's own data carries them: the build always writes every one. */
export type EngineUrls = Required<EngineOptions>;

/** The page's data cut to those four, and the same object until one of them changes. */
export function useEngineOptions({ themeBase, runtimeUrl, engineUrl, dagreUrl }: EngineOptions): EngineOptions {
	return React.useMemo(() => ({ themeBase, runtimeUrl, engineUrl, dagreUrl }), [themeBase, runtimeUrl, engineUrl, dagreUrl]);
}
