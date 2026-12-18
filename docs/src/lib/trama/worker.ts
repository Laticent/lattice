/**
 * The fixed-positions router off the page's thread: `routeWorker(win, graphLayoutKernel)` starts a worker that runs
 * `K.route` and answers each call by promise. The same delivery as the pipeline's live layout (pipeline.ts
 * `liveWorker`): the worker is built from the kernel's own source (`kernelFactory.toString()`) in a blob, so it needs
 * no file of its own, and `route` needs no dagre, so nothing else is loaded into it.
 *
 * SERIALIZATION. Like the kernel and the pipeline, this function closes over nothing, so a host may ship it as source.
 *
 * FAILURE. A host that blocks blob workers gets null. Calls run one at a time, each with its own deadline (3 s by
 * default) from the moment the worker starts it. A call that errors or runs past it resolves null alone, and a fresh
 * worker takes the rest; three failures in a row stop the worker for good, and every later call resolves null, so the
 * host falls back the way it would with no worker at all.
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
    const deadline = opts?.deadline ?? 3000;
    // ONE CALL AT A TIME. The host posts the next call only when the last one is answered, so each call's clock starts
    // when the worker starts it, never in a queue: how many slides of a deck get routed does not depend on how many
    // came before or on how fast the machine is (#32). A call past its deadline resolves null by itself, and the worker,
    // which may still be busy with it, is replaced; three such failures in a row stop routing for good.
    type Job = { n: number; args: RouteCall; done: (geo: Geometry | null) => void };
    const queue: Job[] = [];
    let current: Job | null = null;
    let timer = 0;
    let id = 0;
    let strikes = 0;
    let dead = false;
    let worker: Worker | null = null;
    const spawn = () => {
      const w = new win.Worker(url);
      w.onmessage = (e: MessageEvent) => {
        if (w !== worker || !current || e.data?.id !== current.n) return;
        strikes = 0;
        finish(e.data.geo ?? null);
      };
      w.onerror = () => {
        if (w === worker) fail();
      };
      worker = w;
    };
    const finish = (geo: Geometry | null) => {
      win.clearTimeout(timer);
      const job = current;
      current = null;
      job?.done(geo);
      pump();
    };
    const stop = () => {
      if (dead) return;
      dead = true;
      win.clearTimeout(timer);
      try {
        worker?.terminate();
      } catch (_e) {
        /* gone */
      }
      worker = null;
      try {
        win.URL.revokeObjectURL(url);
      } catch (_e) {
        /* gone */
      }
      const left = current ? [current, ...queue] : [...queue];
      current = null;
      queue.length = 0;
      for (const job of left) job.done(null);
    };
    // The current call failed (its deadline, or the worker errored): it resolves null, and a fresh worker takes the rest.
    const fail = () => {
      try {
        worker?.terminate();
      } catch (_e) {
        /* gone */
      }
      worker = null;
      if (++strikes >= 3) return stop();
      try {
        spawn();
      } catch (_e) {
        return stop();
      }
      finish(null);
    };
    const pump = () => {
      if (dead || current || !queue.length || !worker) return;
      current = queue.shift() as Job;
      const job = current;
      timer = win.setTimeout(() => {
        if (current === job) fail();
      }, deadline);
      worker.postMessage({ id: job.n, args: job.args });
    };
    spawn();
    return {
      get dead() {
        return dead;
      },
      route(args: RouteCall) {
        if (dead) return Promise.resolve(null);
        return new Promise<Geometry | null>((resolve) => {
          queue.push({ n: ++id, args, done: resolve });
          pump();
        });
      },
      dispose: stop,
    };
  } catch (_e) {
    return null;
  }
}
