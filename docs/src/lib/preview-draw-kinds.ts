// Which figure kinds the page has given back to the preview frames. A leaf, so the lazily loaded host
// (preview-draw-host-impl.ts) reads it without importing preview-draw-host.ts back.

const down = new Set<string>();
export const markDrawKindDown = (kind: string) => void down.add(kind);
/** Has the page given this kind back? For good: nothing takes a kind off `down`, so the page draws it until it reloads. */
export const drawKindIsDown = (kind: string) => down.has(kind);
