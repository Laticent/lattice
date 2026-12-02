import type { BrowserContext, Page } from '@playwright/test';

// The vendored Mermaid runtime, and nothing else. It loads as a classic script that sets
// `window.mermaid`, so a spec that is not about diagrams swaps it for an inert one.
//
// Match the file name exactly. The old pattern, /mermaid.*\.js($|\?)/, also caught our own
// modules with "mermaid" in their path: `mermaid-parse` and `mermaid.draw-host` in the build, and
// `src/playground/mermaid-arrows.js` on the dev server. A module replaced by a body with no
// exports fails to import, so the Playground editor never mounted and `.cm-content` never
// appeared (playground-explore.spec.ts, red on the dev server since #3187 split that file out).
export const MERMAID_RUNTIME = /\/mermaid\.min\.js(?:[?#]|$)/;

const INERT_MERMAID = 'window.mermaid={initialize(){},run(){},render(){return{svg:""}}};';

/** Serve an inert Mermaid runtime to every page in `target`. */
export async function stubMermaidRuntime(target: BrowserContext | Page): Promise<void> {
	await target.route(MERMAID_RUNTIME, (route) => route.fulfill({ contentType: 'text/javascript', body: INERT_MERMAID }));
}
