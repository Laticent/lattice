import { createHash } from 'node:crypto';

/** For `vi.mock('@/lib/vault/path', hashNow)`: hashes in the same turn, because the thread pool's answer comes at no fixed turn. */
export const hashNow = async (real: () => Promise<unknown>) => ({ ...((await real()) as object), sha256: async (b: Uint8Array) => createHash('sha256').update(b).digest('hex') });
