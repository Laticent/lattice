// Local #3644 experiment. Chromium's state-preserving move is needed for this handoff.
import { bakeSourceKey, createSingleSlideRenderer, type NewcomerBake, type SingleSlideOptions, type SingleSlideRenderer } from '@/playground/single-slide-render';

type ClaimInputs = { sample: string; slideIndex?: number; paletteOverride?: string; modeOverride?: 'light' | 'dark' };
type Adopted = { host: HTMLElement; renderer: SingleSlideRenderer; moved: Promise<void> };

declare global {
	interface Window {
		__studioConcurrentExperiment?: boolean;
		__studioExperimentLiveHostAttached?: boolean;
		__studioPreviewExperimentReady?: Promise<void>;
		__releaseStudioPreviewExperiment?: () => void;
		__claimStudioPreviewExperiment?: (destination: HTMLElement, inputs: ClaimInputs) => Adopted | undefined;
		__studioPreviewExperiment?: { ready?: number; handoff?: number; sameDocument?: boolean; movedBy?: number; before?: DOMRect; after?: DOMRect; outcome?: string };
	}
}

async function boot() {
	const release = window.__releaseStudioPreviewExperiment;
	if (!release) return;
	const report = (window.__studioPreviewExperiment = {} as NonNullable<Window['__studioPreviewExperiment']>);
	let claimed = false;
	let host: HTMLElement | undefined;
	let renderer: SingleSlideRenderer | undefined;
	function fallback(outcome: string) {
		report.outcome = outcome;
		renderer?.dispose();
		host?.remove();
		release?.();
	}
	try {
		const bake: NewcomerBake | null | undefined = await window.__studioBake;
		if (window.__studioExperimentLiveHostAttached) return fallback('workspace mounted before early frame');
		const shellBox = document.getElementById('ssr-slidebox');
		const init = document.querySelector('script[data-studio-preview-experiment]');
		if (!bake || !shellBox || !init || typeof Element.prototype.moveBefore !== 'function') return fallback('unavailable');
		const { options, sample } = JSON.parse(init.textContent ?? '') as { options: SingleSlideOptions; sample: string };
		host = document.createElement('div');
		host.dataset.studioEarlyPreview = '';
		host.role = 'figure';
		host.setAttribute('aria-label', 'Live deck preview');
		host.style.cssText = 'position:absolute;inset:0;overflow:hidden';
		shellBox.append(host);
		renderer = createSingleSlideRenderer({ ...options, scaleImages: true, liveLayout: true });
		if (!renderer.adoptBake(host, bake, { markdown: sample, slideIndex: 0 })) return fallback('bake refused');
		const frame = host.querySelector<HTMLIFrameElement>('iframe.live');
		if (!frame) return fallback('missing iframe');

		const ownedHost = host;
		const ownedRenderer = renderer;
		window.__claimStudioPreviewExperiment = (destination, inputs) => {
			window.__claimStudioPreviewExperiment = undefined;
			if (inputs.slideIndex !== 0 || (inputs.paletteOverride ?? bake.palette) !== bake.palette ||
				(inputs.modeOverride ?? bake.write.mode) !== bake.write.mode || bakeSourceKey(inputs.sample) !== bake.src) {
				fallback('live input mismatch');
				return undefined;
			}
			claimed = true;
			const moved = new Promise<void>(resolve => {
				const tryMove = () => {
					if (!destination.isConnected || !ownedHost.isConnected) {
						report.outcome = 'lost host before handoff';
						resolve();
						return;
					}
					if (report.ready == null) {
						requestAnimationFrame(tryMove);
						return;
					}
					const documentBefore = frame.contentDocument;
					const before = frame.getBoundingClientRect();
					const target = destination.getBoundingClientRect();
					const keys = ['x', 'y', 'width', 'height'] as const;
					if (keys.some(key => Math.abs(before[key] - target[key]) > 0.5)) {
						requestAnimationFrame(tryMove);
						return;
					}
					report.before = before;
					destination.moveBefore(ownedHost, null);
					ownedHost.removeAttribute('aria-label');
					ownedRenderer.scaleFrame(ownedHost);
					const after = frame.getBoundingClientRect();
					report.after = after;
					report.sameDocument = frame.contentDocument === documentBefore;
					report.movedBy = Math.max(...keys.map(key => Math.abs(before[key] - after[key])));
					report.handoff = performance.now();
					report.outcome = 'adopted';
					resolve();
				};
				requestAnimationFrame(tryMove);
			});
			return { host: ownedHost, renderer: ownedRenderer, moved };
		};
		const slot = frame.parentElement;
		if (!slot) return fallback('missing iframe slot');
		const started = performance.now();
		while (frame.style.opacity !== '1' || Number(getComputedStyle(slot).opacity) < 0.99 || frame.contentDocument?.fonts.status !== 'loaded') {
			await new Promise(requestAnimationFrame);
			if (!claimed && performance.now() - started > 12000) return fallback('frame readiness timed out');
		}
		await new Promise(requestAnimationFrame);
		if (!frame.contentDocument?.querySelector('.lattice')) return fallback('missing slide');
		const nacre = shellBox.querySelector<HTMLElement>('.nacre-loader');
		if (nacre) nacre.hidden = true;
		report.ready = performance.now();
		report.outcome = 'awaiting handoff';
		release();
	} catch (err) {
		console.error('preview-first experiment', err);
		fallback('error');
	}
}

void boot();
