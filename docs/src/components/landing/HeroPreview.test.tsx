import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HeroPreview, { type HeroData } from './HeroPreview';

// Stub the shared <DeckPreview> bridge so the island never touches the engine: these tests
// assert the island's own job (one labeled host, and telling the demo figure when the slide
// painted), not the separately tested render. `paints` decides whether the stub reports a paint.
let paints = true;
vi.mock('@/components/DeckPreview', async () => {
	const React = await import('react');
	return {
		default: (props: { onPaint?: (p: { sample: string; extraCss: undefined }) => void; 'aria-label'?: string; className?: string }) => {
			React.useEffect(() => {
				if (paints) props.onPaint?.({ sample: '', extraCss: undefined });
			}, [props.onPaint]);
			return <figure aria-label={props['aria-label']} className={props.className} />;
		},
	};
});

const DATA: HeroData = {
	sample: '<!-- @meta{layout=verdict-grid} -->\n# x',
	drawn: false,
	componentName: 'verdict-grid',
	themeBase: '/themes/',
	runtimeUrl: '/runtime.js',
	engineUrl: '/engine.js',
	// Local paths, never a CDN — these are required on the island's props precisely so
	// a host that forgets them fails here. See test/unit/docs/no-cdn-runtime.test.js.
	dagreUrl: '/dagre.js',
	katexUrl: '/katex.css',
};

function inDemo() {
	const fig = document.createElement('figure');
	fig.setAttribute('data-hero-demo', '');
	document.body.appendChild(fig);
	return fig;
}

describe('HeroPreview island', () => {
	afterEach(() => {
		paints = true;
		document.body.innerHTML = '';
	});

	it('renders one labeled live slide host, with no Preview/Source tabs', () => {
		render(<HeroPreview data={DATA} />);
		expect(screen.getByLabelText('A verdict-grid slide rendered by Lattice')).not.toBeNull();
		expect(screen.queryByRole('tab')).toBeNull();
	});

	it('marks the demo painted once the slide paints', async () => {
		const fig = inDemo();
		render(<HeroPreview data={DATA} />, { container: fig });
		await waitFor(() => expect(fig.hasAttribute('data-painted')).toBe(true));
	});

	it('leaves the demo unmarked while the slide has not painted', () => {
		paints = false;
		const fig = inDemo();
		render(<HeroPreview data={DATA} />, { container: fig });
		expect(fig.hasAttribute('data-painted')).toBe(false);
	});

	it('carries the lx-ui island scope class', () => {
		const { container } = render(<HeroPreview data={DATA} />);
		expect(container.querySelector('.lx-ui')).not.toBeNull();
	});
});
