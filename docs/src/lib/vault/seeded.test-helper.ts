/** What the vault's unit tests share: a seeded generator and a Blob's text. Never imported by product code. */

/** mulberry32, the seeded generator sync's backoff already uses, so a failing run reproduces from its printed seed (#32). */
export { seeded as mulberry32 } from '../drive-sync/drive-api';

/** A Blob's bytes as UTF-8 text. */
export const text = async (b: Blob): Promise<string> => new TextDecoder().decode(new Uint8Array(await b.arrayBuffer()));
