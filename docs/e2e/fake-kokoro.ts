import type { Page } from '@playwright/test';

// A STAND-IN FOR kokoro-js, served at https://esm.run/kokoro-js by the specs that load the on-device voice. It has the
// one surface the voice worker (src/playground/kokoro-worker.js) calls, and its `from_pretrained` waits until the TEST
// says the "download" is done, so a spec decides when the voice arrives.
//
// THE RELEASE GOES TO THE WORKER ITSELF (`worker.postMessage`), not over a BroadcastChannel. The fake used to wait on a
// `BroadcastChannel('fake-kokoro')` that the page posted 'go' to, and Chromium registers a new channel with the browser
// process asynchronously: a 'go' posted before the worker's channel finished registering was dropped, and the load
// hung at its progress for good. model-spine's "Present waits for the on-device voice" lost it 3 runs in 30 at 4 workers
// (the worker logged `from_pretrained` 40 times and the 'go' 39). A message to the worker is queued in order and never
// dropped. The worker's own handler ignores the release, which has no `type` it knows.
//
// The fake registers its listener BEFORE it reports progress, and `releaseFakeKokoro` posts only after the worker has
// reported it (`kokoro-progress-seen`), so the release can never arrive before something is listening for it.

/** The module source. `progress` is the percentage the fake reports before it waits; `listVoices` adds an empty
 *  `list_voices()`, for a spec whose path calls it. */
export function fakeKokoroModule({ progress = 0, listVoices = false }: { progress?: number; listVoices?: boolean } = {}): string {
	return `
export class KokoroTTS {
  static from_pretrained(_id, opts) {
    return new Promise((resolve) => {
      const go = (e) => {
        if (e.data?.fakeKokoro !== 'go') return;
        self.removeEventListener('message', go);
        resolve(new KokoroTTS());
      };
      self.addEventListener('message', go);
      opts?.progress_callback?.({ status: 'progress', file: 'model.onnx', progress: ${progress} });
    });
  }
  async generate() {
    const rate = 24000, n = Math.floor(rate * 0.3), audio = new Float32Array(n);
    for (let i = 0; i < n; i++) audio[i] = 0.2 * Math.sin((2 * Math.PI * 440 * i) / rate);
    return { audio, sampling_rate: rate };
  }${listVoices ? '\n  list_voices() {}' : ''}
}
export default { KokoroTTS };
`;
}

/** Undo the fixture's worker block (`gotoStudio` makes the Kokoro worker throw, so no spec pulls the real model) and
 *  keep every Kokoro worker the page builds, marking each once it has reported progress. Call it after `gotoStudio` and
 *  before anything builds the worker. The block is a subclass, so its prototype is the native Worker. */
export async function unblockKokoroWorker(page: Page): Promise<void> {
	await page.evaluate(() => {
		const Native = Object.getPrototypeOf(window.Worker) as typeof Worker;
		const kept: Worker[] = [];
		(window as unknown as { __kokoroWorkers: Worker[] }).__kokoroWorkers = kept;
		window.Worker = class extends Native {
			constructor(url: string | URL, options?: WorkerOptions) {
				super(url, options);
				if (!/kokoro-worker/.test(String(url))) return;
				kept.push(this);
				this.addEventListener('message', (e) => {
					if ((e.data as { type?: string })?.type === 'progress') (this as unknown as { seen?: boolean }).seen = true;
				});
			}
		};
	});
}

/** Has a Kokoro worker reported progress, so its fake is listening for the release? */
export const kokoroWaiting = (page: Page) =>
	page.evaluate(() => (window as unknown as { __kokoroWorkers?: { seen?: boolean }[] }).__kokoroWorkers?.some((w) => w.seen) === true);

/** Finish the fake "download": post the release to every Kokoro worker that has reported progress. */
export async function releaseFakeKokoro(page: Page): Promise<void> {
	await page.evaluate(() => {
		for (const w of (window as unknown as { __kokoroWorkers?: (Worker & { seen?: boolean })[] }).__kokoroWorkers ?? []) if (w.seen) w.postMessage({ fakeKokoro: 'go' });
	});
}
