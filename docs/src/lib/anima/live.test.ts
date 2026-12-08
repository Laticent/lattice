// @vitest-environment jsdom
// The live entry (live.ts): the load gate, the eager path, the import backstop and dispose. The scene host is a
// stand-in that counts what the entry asks of it; scene-host.test.ts covers the real one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { made } = vi.hoisted(() => ({ made: [] as { rebinds: number; destroys: number }[] }));
vi.mock('./scene-host', () => ({
  createSceneHost: () => {
    const h = { rebinds: 0, destroys: 0 };
    made.push(h);
    return {
      rebind: () => {
        h.rebinds++;
      },
      destroy: () => {
        h.destroys++;
      },
    };
  },
}));

import { createLiveHost } from './live';
import { PREHIDE_CLASS } from './motion';

const svc = vi.fn(async () => ({ sanitize: (s: string) => s, loadSvgFlattener: async () => ({ flattenSvgStyles: null }), undrawnFenceSelector: 'pre.undrawn' }));
const services = svc;
/** Wait until every load started so far has run to its end: its inputs resolved, then its promise chain drained. */
async function drained(): Promise<void> {
  await Promise.all([import('./scene-host'), ...svc.mock.results.map((r) => r.value)]);
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

function frameWith(html: string): HTMLIFrameElement {
  const f = document.createElement('iframe');
  document.body.appendChild(f);
  (f.contentDocument as Document).body.innerHTML = html;
  return f;
}
const SCENE = '<section class="scene" data-scene-spec="{}"></section>';
const CHART = '<section class="funnel"><figure><svg><polygon data-mark="0"></polygon></svg></figure></section>';

beforeEach(() => {
  made.length = 0;
  svc.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('the live entry', () => {
  it('loads nothing for a slide with nothing to move', async () => {
    const f = frameWith('<section><p>still</p></section>');
    const lh = createLiveHost({ getFrame: () => f, getSetting: () => null, loadServices: services });
    lh.sync();
    expect(svc).not.toHaveBeenCalled(); // the gate is synchronous: nothing started loading
    expect(made).toHaveLength(0);
  });

  it('loads the scene host for a scene slide and rebinds it on every later sync', async () => {
    const f = frameWith(SCENE);
    const lh = createLiveHost({ getFrame: () => f, getSetting: () => null, loadServices: services });
    lh.sync();
    await vi.waitFor(() => expect(made[0]?.rebinds).toBe(1));
    lh.sync();
    expect(made).toHaveLength(1);
    expect(made[0].rebinds).toBe(2);
  });

  it('loads for a class-less chart only when the deck plays motion, and pre-hides it first', async () => {
    const off = frameWith(CHART);
    createLiveHost({ getFrame: () => off, getSetting: () => null, loadServices: services }).sync();
    expect(svc).not.toHaveBeenCalled();
    const on = frameWith(CHART);
    createLiveHost({ getFrame: () => on, getSetting: (k) => (k === 'motion' ? 'on' : null), loadServices: services }).sync();
    expect(on.contentDocument?.querySelector('figure')?.classList.contains(PREHIDE_CLASS)).toBe(true);
    await vi.waitFor(() => expect(made).toHaveLength(1));
  });

  it('reveals a pre-hidden chart when the services fail to load', async () => {
    const f = frameWith(CHART);
    const lh = createLiveHost({ getFrame: () => f, getSetting: (k) => (k === 'motion' ? 'on' : null), loadServices: () => Promise.reject(new Error('offline')) });
    lh.sync();
    await vi.waitFor(() => expect(f.contentDocument?.querySelector(`.${PREHIDE_CLASS}`)).toBeNull());
    expect(made).toHaveLength(0);
  });

  it('reveals a pre-hidden chart when the load hangs past the backstop', async () => {
    vi.useFakeTimers();
    const f = frameWith(CHART);
    const lh = createLiveHost({ getFrame: () => f, getSetting: (k) => (k === 'motion' ? 'on' : null), loadServices: () => new Promise(() => {}) });
    lh.sync();
    expect(f.contentDocument?.querySelector(`.${PREHIDE_CLASS}`)).not.toBeNull();
    vi.advanceTimersByTime(1800);
    expect(f.contentDocument?.querySelector(`.${PREHIDE_CLASS}`)).toBeNull();
  });

  it('an eager host rebinds as soon as it lands, before any slide asks for motion', async () => {
    const f = frameWith('<section><pre class="undrawn">graph</pre></section>');
    createLiveHost({ getFrame: () => f, getSetting: () => null, loadServices: services, eager: true });
    await vi.waitFor(() => expect(made[0]?.rebinds).toBe(1));
  });

  it('a load pending at dispose builds nothing, and a sync after dispose builds exactly one host', async () => {
    const f = frameWith(SCENE);
    const lh = createLiveHost({ getFrame: () => f, getSetting: () => null, loadServices: services });
    lh.sync();
    lh.dispose();
    lh.sync(); // a StrictMode remount reuses this object
    // Both syncs' continuations rebind the one host; rebind() is a diff, so a second call is a no-op.
    await vi.waitFor(() => expect(made[0]?.rebinds).toBeGreaterThanOrEqual(1));
    await drained();
    expect(svc).toHaveBeenCalledTimes(2); // both loads ran to their end, and only the second built
    expect(made).toHaveLength(1);
    lh.dispose();
    expect(made[0].destroys).toBe(1);
  });

  it('an eager load pending at unmount builds nothing', async () => {
    const f = frameWith(SCENE);
    const lh = createLiveHost({ getFrame: () => f, getSetting: () => null, loadServices: services, eager: true });
    lh.dispose();
    await drained();
    expect(svc).toHaveBeenCalledTimes(1);
    expect(made).toHaveLength(0);
  });
});
