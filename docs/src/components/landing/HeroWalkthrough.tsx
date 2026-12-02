// The hero's walkthrough (owner, #3765 round 2: "a wire frame animation of the Studio ... simulating
// writing, simulating using AI ... faithful to how the Studio looks"). A line drawing of the real
// Studio — top bar, the Compose editor with its layout pill, the preview, the slide strip, the
// "New slide" gallery and the Chat panel — that plays one story in three steps, AI last:
//   1 Choose a layout · 2 Write; the slide updates as each line lands · 3 The assistant sharpens it, you approve.
// CSS only (landing.css "Hero walkthrough"): transforms, opacity and clip-path on one 12 s timeline,
// twice, then it rests on the finished frame. A pause toggle (a checkbox, no script) stops it;
// reduced motion shows only the finished frame. The slide is drawn in CSS, not rendered, and the
// caption says so; the live slides are one scroll down. Its numbers add up: 12.0 + 3.1 + 0.8 − 1.2
// − 0.1 = 14.6, 22% growth. Server-rendered, no hooks, no client directive: zero JavaScript.
// Every element repeats nothing, so short plain classes keep the home page's HTML under its ceiling.

const LINES: [string, string][] = [
	['Last year', '$12.0M'],
	['New customers', '+$3.1M'],
	['Price', '+$0.8M'],
	['Churn', '−$1.2M'],
	['Currency', '−$0.1M'],
	['This year', '$14.6M'],
];

// Each bar: [bottom %, height %, kind] on a 0–16 scale.
const BARS: [number, number, 't' | 'u' | 'd'][] = [
	[0, 75, 't'],
	[75, 19.4, 'u'],
	[94.4, 5, 'u'],
	[91.9, 7.5, 'd'],
	[91.3, 0.6, 'd'],
	[0, 91.3, 't'],
];

// The x-axis, short so six labels fit under six bars at a phone's width.
const AXIS = ['2025', 'New', 'Price', 'Churn', 'FX', '2026'];

// Three steps, not four: Lattice designs AS you write (the Studio re-renders on each edit), so
// "Lattice designs it" is not a step of its own; the slide keeps up inside step 2 (owner, #3765).
const STEPS = ['Choose a layout', 'Write. The slide keeps up.', 'The assistant sharpens it. You approve.'];

export function HeroWalkthrough() {
	return (
		<figure className="wt lx-ui m-0">
			<input type="checkbox" id="wt-pause" className="wt-pause sr-only" />
			<ol className="wt-steps" aria-label="What the sketch shows">
				{STEPS.map((s, i) => (
					<li key={s} className={`wt-step wt-s${i + 1}`}>
						<span className="wt-n" aria-hidden="true">
							{i + 1}
						</span>
						{s}
					</li>
				))}
			</ol>
			<div className="wt-win" aria-hidden="true">
				<div className="wt-bar">
					<i className="wt-logo" />
					<b>Q3 board update</b>
					<span className="wt-tab">Write</span>
					<span className="wt-present">Present</span>
				</div>
				<div className="wt-body">
					<div className="wt-ed">
						<span className="wt-pill">
							<span className="wt-sw">
								<span className="wt-p1">content</span>
								<span className="wt-p2">waterfall</span>
							</span>
							<span className="ico ico-chevron-down" />
						</span>
						<p className="wt-h">
							<span className="wt-type">Revenue grew 22% this year.</span>
						</p>
						<ul className="wt-lines">
							{LINES.map(([k, v], i) => (
								<li key={k} className={`wt-l wt-l${i + 1}`}>
									{k} <code>{v}</code>
								</li>
							))}
						</ul>
						<div className="wt-gal">
							<span className="wt-search">
								Search 80 slides: <span className="wt-q">water</span>
							</span>
							<span className="wt-tile">Big number</span>
							<span className="wt-tile wt-pick">Waterfall</span>
							<span className="wt-tile">Funnel</span>
							<span className="wt-tile">Steps</span>
						</div>
						<div className="wt-chat">
							<b>Chat</b>
							<p className="wt-ask">
								<span className="wt-type2">Make the headline say why.</span>
							</p>
							<div className="wt-card">
								<span>Slide 1 · headline</span>
								<span className="wt-apply wt-sw">
									<span className="wt-a1">Apply</span>
									<span className="wt-a2">Applied</span>
								</span>
							</div>
						</div>
					</div>
					<div className="wt-pv">
						<div className="wt-slide">
							<p className="wt-st">
								<span className="wt-t1">Revenue grew 22% this year.</span>
								<span className="wt-t2">New customers drove most of the growth.</span>
							</p>
							<div className="wt-chart">
								{BARS.map(([b, h, k], i) => (
									<i
										// biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing, never reordered.
										key={i}
										className={`wt-b wt-b${i + 1} wt-${k}`}
										style={{ bottom: `${b}%`, height: `${h}%` }}
									/>
								))}
							</div>
							<div className="wt-ax">
								{AXIS.map((a, i) => (
									<span key={a} className={`wt-b${i + 1}`}>
										{a}
									</span>
								))}
							</div>
						</div>
						<span className="wt-new">
							<span className="ico ico-plus" /> New slide
						</span>
					</div>
				</div>
				<i className="wt-ptr" />
			</div>
			<figcaption className="wt-cap">
				<span>A sketch of the Studio: you write, Lattice designs, and the assistant helps only when you ask.</span>
				<label htmlFor="wt-pause" className="wt-ctl">
					<span className="wt-ctl-on">Pause</span>
					<span className="wt-ctl-off">Play</span>
				</label>
			</figcaption>
		</figure>
	);
}
