// @vitest-environment jsdom
// frame-hosts.ts: runs every plugin's live host over one frame, names no plugin, and contains one host's fault.
import { describe, expect, it, vi } from 'vitest';

type Calls = { sync: number; pause: number; dispose: number; watch: number; unwatch: number; settings: (string | null)[] };
const hosts: Calls[] = [];
let throwOnSync = false;
vi.mock('./plugin-live.generated', () => {
  const make = (opts: { getSetting: (k: string) => string | null }) => {
    const c: Calls = { sync: 0, pause: 0, dispose: 0, watch: 0, unwatch: 0, settings: [] };
    hosts.push(c);
    return {
      sync: () => {
        c.sync++;
        c.settings.push(opts.getSetting('motion'));
        if (throwOnSync && hosts.indexOf(c) === 0) throw new Error('boom');
      },
      pause: () => {
        c.pause++;
      },
      dispose: () => {
        c.dispose++;
      },
      watch: () => {
        c.watch++;
        return () => {
          c.unwatch++;
        };
      },
    };
  };
  return { PLUGIN_LIVE_HOSTS: [{ plugin: 'a', create: make }, { plugin: 'b', create: make }] };
});

import { createFrameHosts } from './frame-hosts';

describe('the frame hosts', () => {
  it('drives every live host, reads front matter from the current source, and contains one host throwing', () => {
    hosts.length = 0;
    let src = '---\nmotion: on\n---\n# A';
    const fh = createFrameHosts(() => null, () => src);
    fh.sync();
    expect(hosts.map((h) => h.settings)).toEqual([['on'], ['on']]);
    src = '---\nmotion: off\n---\n# A';
    throwOnSync = true;
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    fh.sync();
    throwOnSync = false;
    expect(hosts[1].settings).toEqual(['on', 'off']); // the second host ran though the first threw
    expect(err).toHaveBeenCalledOnce();
    err.mockRestore();
    const off = fh.watch(new EventTarget(), () => {});
    off();
    fh.pause();
    fh.dispose();
    for (const h of hosts) expect([h.watch, h.unwatch, h.pause, h.dispose]).toEqual([1, 1, 1, 1]);
  });
});
