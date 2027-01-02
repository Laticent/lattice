// captureSlot's last check before the camera draws a slide: the scroller is still quiet once the capture code has loaded.
// studio-map-posters.spec.ts saw a capture start within 250 ms of a scroll (#3045): the pool checked for a quiet
// scroller, then the capture awaited its imports, and a scroll landed in between.
import { afterEach, describe, expect, it, vi } from 'vitest';

// The shared slide camera, stood in: these tests are about whether a capture starts and what it is handed.
const camera = vi.hoisted(() => ({
	shoot: vi.fn(async (_section: unknown, _opts: unknown): Promise<HTMLCanvasElement> => {
		throw new Error('stop after the camera starts: this test is about whether it starts');
	}),
}));
const shoot = camera.shoot;
// Two vendored faces; a slide drawn in Inter must carry Inter's and not Fraunces'.
const FACES = "@font-face{font-family:'Inter';font-weight:400;src:url(data:font/woff2;base64,AAA) format('woff2');}@font-face{font-family:'Fraunces';font-weight:700;src:url(data:font/woff2;base64,BBB) format('woff2');}";
// The builder writes the rules of the families it is asked for; `fonts.fail` makes a face unobtainable.
const fonts = vi.hoisted(() => ({ fail: false, asked: [] as string[][] }));
vi.mock('../../playground/font-embed.js', () => ({
	buildFamilyFontCss: async (faces: Array<{ family: string }>) => {
		const families = faces.map((f) => f.family);
		fonts.asked.push(families);
		if (fonts.fail) throw new Error('font fetch failed');
		return FACES.split('@font-face')
			.filter((r) => families.some((f) => r.toLowerCase().includes(`'${f}'`)))
			.map((r) => `@font-face${r}`)
			.join('');
	},
	isVendoredFontUrl: (url: string) => url.startsWith('/fonts/'),
}));
vi.mock('../../../../lib/core/slide-camera.mjs', () => ({ pseudoContentText: () => '', captureSlideCanvas: camera.shoot }));

import { captureSlot, drawnBySlide, facesOf, SCROLLED, slideTextOf } from './pool-capture';

function slot() {
	const s = document.createElement('div');
	const f = document.createElement('iframe');
	s.appendChild(f);
	document.body.appendChild(s);
	f.contentDocument?.body.insertAdjacentHTML('beforeend', '<div class="feybon"><section style="font-family: Inter, sans-serif"><h1>Hi</h1></section></div>');
	const section = f.contentDocument?.querySelector('section') as HTMLElement;
	// jsdom lays nothing out: give the slide and its slot the sizes a real one has.
	Object.defineProperty(section, 'offsetWidth', { value: 1280 });
	Object.defineProperty(section, 'offsetHeight', { value: 720 });
	s.getBoundingClientRect = () => ({ width: 160, height: 90, top: 0, left: 0, right: 160, bottom: 90, x: 0, y: 0, toJSON: () => ({}) });
	return s;
}

afterEach(() => {
	shoot.mockClear();
	fonts.fail = false;
	fonts.asked.length = 0;
	document.body.replaceChildren();
});

describe('captureSlot asks once more whether the reader is scrolling, after its code has loaded', () => {
	it('draws nothing and answers SCROLLED when a scroll landed while it loaded', async () => {
		let asked = 0;
		const got = await captureSlot(slot(), () => true, () => {
			asked++;
			return false;
		});
		expect(got).toBe(SCROLLED);
		expect(asked).toBe(1);
		expect(shoot).not.toHaveBeenCalled();
	});
	it('starts the camera when the scroller is still quiet', async () => {
		const got = await captureSlot(slot(), () => true, () => true);
		expect(shoot).toHaveBeenCalledTimes(1);
		expect(got).toBe(null); // the stood-in camera throws, which a capture answers with null
	});
});

// A poster stays on screen once it exists (StudioMap.tsx), so it is drawn in the slide's own faces, never a fallback:
// one drawn without them re-wrapped a title and overlapped a dense column.
describe('a poster carries the slide\'s own fonts, or is not taken', () => {
	it('asks for the slide\'s families and hands their faces to the camera, with the vendored files it may leave out', async () => {
		await captureSlot(slot(), () => true, () => true);
		expect(fonts.asked[0]).toContain('inter');
		const opts = (shoot.mock.calls[0] as unknown as [unknown, { fontCss?: string; hostFamilies?: (url: string) => boolean; face?: string; sheet?: string }])[1];
		expect(opts.face).toBe('screen');
		expect(opts.sheet, "the camera's default, only the slide's own rules, not the frame's whole sheet (#4067)").toBeUndefined();
		expect(opts.fontCss).toContain("font-family:'Inter'");
		expect(opts.fontCss).not.toContain('Fraunces');
		expect(opts.hostFamilies?.('/fonts/inter.woff2')).toBe(true);
		expect(opts.hostFamilies?.('https://example.com/mine.woff2')).toBe(false);
	});
	it('takes no picture when a face cannot be had: a fallback-face poster would be kept for good', async () => {
		fonts.fail = true;
		expect(await captureSlot(slot(), () => true, () => true)).toBeNull();
		expect(shoot).not.toHaveBeenCalled();
	});
	it('reads an icon\'s glyph into the slide\'s text, except on a slide that draws its icons as <svg>', () => {
		const sec = document.createElement('section');
		sec.innerHTML = '<p>Hi</p><i data-glyph="\uE019"></i>';
		expect(slideTextOf(sec, () => '')).toContain('\uE019');
		sec.classList.add('icon-svg');
		expect(slideTextOf(sec, () => '')).not.toContain('\uE019');
	});
	it('reads the face a ::before draws in, which no element on the slide may use', () => {
		const sec = document.createElement('section');
		sec.style.fontFamily = 'Outfit';
		sec.innerHTML = '<p class="step">Plan</p>';
		document.body.appendChild(sec);
		// jsdom computes no pseudo-element styles, so the browser's answer for the step counter is stood in.
		const real = window.getComputedStyle.bind(window);
		const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => {
			if (pseudo === '::before' && (el as HTMLElement).classList.contains('step'))
				return { content: '"1"', fontFamily: '"JetBrains Mono", monospace', fontWeight: '700', fontStyle: 'normal' } as CSSStyleDeclaration;
			const cs = real(el);
			return pseudo ? ({ ...cs, content: 'none' } as CSSStyleDeclaration) : cs;
		});
		try {
			expect(facesOf(sec)).toContainEqual({ family: 'jetbrains mono', weight: 700, style: 'normal' });
		} finally {
			spy.mockRestore();
			sec.remove();
		}
	});
	it('skips a pseudo-element that draws nothing, and reads a list item\'s ::marker', () => {
		const sec = document.createElement('section');
		sec.style.fontFamily = 'Outfit';
		sec.innerHTML = '<p class="quiet">Plan</p><ul><li>Item</li></ul>';
		document.body.appendChild(sec);
		const real = window.getComputedStyle.bind(window);
		const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => {
			if (pseudo === '::before' && (el as HTMLElement).classList.contains('quiet'))
				return { content: 'none', fontFamily: '"Fraunces"', fontWeight: '700', fontStyle: 'normal' } as CSSStyleDeclaration;
			if (pseudo === '::marker' && el.tagName === 'LI') return { content: 'normal', fontFamily: '"Caveat"', fontWeight: '400', fontStyle: 'normal' } as CSSStyleDeclaration;
			const cs = real(el);
			if (!pseudo && el.tagName === 'LI') return { ...cs, display: 'list-item', fontFamily: cs.fontFamily, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle } as CSSStyleDeclaration;
			return pseudo ? ({ ...cs, content: 'none' } as CSSStyleDeclaration) : cs;
		});
		try {
			const faces = facesOf(sec);
			expect(faces.map((f) => f.family)).not.toContain('fraunces');
			expect(faces).toContainEqual({ family: 'caveat', weight: 400, style: 'normal' });
		} finally {
			spy.mockRestore();
			sec.remove();
		}
	});
});

// A poster is kept for good (StudioMap.tsx), so one drawn without a picture the live tile shows (an allowed web picture,
// which the reader refuses) would be a different slide: no poster, and the live frame keeps drawing it.
describe('a picture the slide shows and the camera cannot read means no poster', () => {
	const canvas = () => ({ toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['x'], { type: 'image/jpeg' })) }) as unknown as HTMLCanvasElement;
	it('takes no poster when the slide\'s own <img> could not be read', async () => {
		const s = slot();
		const section = s.querySelector('iframe')?.contentDocument?.querySelector('section') as HTMLElement;
		section.insertAdjacentHTML('beforeend', '<img src="https://photos.example.com/a.jpg">');
		shoot.mockImplementationOnce(async (_section: unknown, opts: unknown) => {
			(opts as { onImageError: (u: string) => void }).onImageError('https://photos.example.com/a.jpg');
			return canvas();
		});
		expect(await captureSlot(s, () => true, () => true)).toBeNull();
	});
	it('still takes it when the picture was read and only its drawing failed: the slide shows the same hole', async () => {
		const s = slot();
		const section = s.querySelector('iframe')?.contentDocument?.querySelector('section') as HTMLElement;
		section.insertAdjacentHTML('beforeend', '<img src="https://photos.example.com/logo.svg">');
		shoot.mockImplementationOnce(async (_section: unknown, opts: unknown) => {
			const err = Object.assign(new Error('cannot be drawn'), { undrawn: true });
			(opts as { onImageError: (u: string, e: Error) => void }).onImageError('https://photos.example.com/logo.svg', err);
			return canvas();
		});
		expect(await captureSlot(s, () => true, () => true)).toBeInstanceOf(Blob);
	});
	it('still takes it when the address is only named by the page\'s stylesheet', async () => {
		shoot.mockImplementationOnce(async (_section: unknown, opts: unknown) => {
			(opts as { onImageError: (u: string) => void }).onImageError('https://theme.example.com/unused.png');
			return canvas();
		});
		const got = await captureSlot(slot(), () => true, () => true);
		expect(got).toBeInstanceOf(Blob);
	});
	it('reads the slide\'s pictures from <img>, SVG <image> and inline styles', () => {
		const sec = document.createElement('section');
		sec.innerHTML = '<img src="https://a.example.com/1.png"><svg><image href="https://a.example.com/2.png"></image></svg><div style="background-image:url(https://a.example.com/3.png)"></div>';
		document.body.appendChild(sec);
		for (const n of [1, 2, 3]) expect(drawnBySlide(sec, `https://a.example.com/${n}.png`)).toBe(true);
		expect(drawnBySlide(sec, 'https://a.example.com/4.png')).toBe(false);
	});
});
