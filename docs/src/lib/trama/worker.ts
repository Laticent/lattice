/**
 * The fixed-positions router off the page's thread: `routeWorker(win, graphLayoutKernel)` starts a worker that runs
 * `K.route` and answers each call by promise. The same delivery as the pipeline's live layout (pipeline.ts
 * `liveWorker`): the worker is built from the kernel's own source (`kernelFactory.toString()`) in a blob, so it needs
 * no file of its own, and `route` needs no dagre, so nothing else is loaded into it.
 *
 * SERIALIZATION. Like the kernel and the pipeline, this function closes over nothing, so a host may ship it as source.
 *
 * FAILURE. A host that blocks blob workers gets null. A worker that errors, or leaves a call unanswered past the
 * deadline (3 s by default), is stopped for good: every call in flight and every later call resolves null, so the host
 * falls back the way it would with no worker at all.
 */
import type { Geometry, GraphKernel, KernelFactory } from './types.js';

/** The arguments `K.route` takes, as one array: plain data, posted to the worker as is. */
export type RouteCall = Parameters<GraphKernel['route']>;

export interface RouteWorker {
  /** Route in the worker. Resolves the drawing, or null when the kernel returned none or the worker failed. */
  route(args: RouteCall): Promise<Geometry | null>;
  /** True once the worker has failed: every call now resolves null at once. */
  readonly dead: boolean;
  /** Stop the worker; calls in flight resolve null. */
  dispose(): void;
}

export function routeWorker(win: (Window & typeof globalThis) | null | undefined, kernelFactory: KernelFactory, opts?: { deadline?: number }): RouteWorker | null {
  try {
    if (!win || typeof win.Worker !== 'function' || typeof win.Blob !== 'function' || !win.URL?.createObjectURL) return null;
    const src =
      `var K=(${kernelFactory.toString()})();` +
      'onmessage=function(e){var d=e.data,geo=null;try{geo=K.route(d.args[0],d.args[1],d.args[2],d.args[3])}catch(_x){}postMessage({id:d.id,geo:geo})};';
    const url = win.URL.createObjectURL(new win.Blob([src], { type: 'text/javascript' }));
    const worker = new win.Worker(url);
    win.URL.revokeObjectURL(url);
    const deadline = opts?.deadline ?? 3000;
    const jobs = new Map<number, (geo: Geometry | null) => void>();
    let id = 0;
    let dead = false;
    const stop = () => {
      if (dead) return;
      dead = true;
      try {
        worker.terminate();
      } catch (_e) {
        /* gone */
      }
      for (const done of jobs.values()) done(null);
      jobs.clear();
    };
    worker.onmessage = (e: MessageEvent) => {
      const done = jobs.get(e.data?.id);
      if (!done) return;
      jobs.delete(e.data.id);
      done(e.data.geo ?? null);
    };
    worker.onerror = stop;
    return {
      get dead() {
        return dead;
      },
      route(args: RouteCall) {
        if (dead) return Promise.resolve(null);
        return new Promise<Geometry | null>((resolve) => {
          const n = ++id;
          jobs.set(n, resolve);
          // A call left unanswered stops the worker: its clock starts at the post, so it counts the queue ahead of it.
          win.setTimeout(() => {
            if (jobs.has(n)) stop();
          }, deadline);
          worker.postMessage({ id: n, args });
        });
      },
      dispose: stop,
    };
  } catch (_e) {
    return null;
  }
}
