// The hero's walkthrough (owner, #3765 round 2: "a wire frame animation of the Studio ... simulating
// writing, simulating using AI ... faithful to how the Studio looks"; #3783: one evening, the night
// before and the room, "Drawing, made faithful"). A line drawing of the real Studio — top bar, the
// Compose editor with its layout pill, the preview and the Chat panel — that plays one story in three
// beats, under a scene line that keeps the clock:
//   1 Wednesday night: you write; the slide keeps up as each line lands.
//   2 The assistant sharpens the headline; you apply it.
//   3 Thursday, 9:00 AM: Present. Their screen shows the slide; yours shows your notes and the next slide.
// CSS only (landing.css "Hero walkthrough"): transforms, opacity and clip-path on one 12 s timeline,
// twice, then it rests on the written slide. A pause toggle (a checkbox, no script) stops it; reduced
// motion shows only that resting frame. Three marks under the window name the beats. Its numbers add up: 12.0 + 3.1 + 0.8 − 1.2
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

// The three beats, named under the window; the one playing is marked (owner, #3783 round 3).
const MARKS = ['You write. The slide keeps up.', 'The assistant sharpens it. You approve.', 'You walk in ready.'];

/** The slide itself: the hero's preview, and (at rest, `tag` off) the "after" of the memo scene. */
export function WaterfallSlide({ tag }: { tag?: boolean }) {
	return (
		<div className="wt-slide">
			{tag && <span className="wt-tag">Their screen</span>}
			<p className="wt-st">
				<span className="wt-t1">Revenue grew 22% this year.</span>
				<span className="wt-t2">Revenue grew 22%, led by new customers.</span>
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
				{/* The axis is the list's own labels, as the waterfall kind prints them. */}
				{LINES.map(([a], i) => (
					<span key={a} className={`wt-b${i + 1}`}>
						{a}
					</span>
				))}
			</div>
		</div>
	);
}

export function HeroWalkthrough() {
	return (
		<figure id="wt-hero" className="wt lx-ui m-0">
			<input type="checkbox" id="wt-pause" className="wt-pause sr-only" />
			<p className="wt-line" aria-hidden="true">
				<span className="wt-ln1">Wednesday, 9:00 PM · the board meets at 9:00 AM</span>
				<span className="wt-ln2">Thursday, 9:00 AM · the boardroom</span>
			</p>
			<div className="wt-win" aria-hidden="true">
				<div className="wt-bar">
					<i className="wt-logo" />
					<b>Board update</b>
					<span className="wt-tab">Write</span>
					<span className="wt-present">Present</span>
				</div>
				<div className="wt-body">
					<i className="wt-stage" />
					<div className="wt-ed">
						<span className="wt-pill">
							waterfall <span className="ico ico-chevron-down" />
						</span>
						<p className="wt-h">
							{/* The same swap as the slide's: Apply changes the words you wrote, not only the preview. */}
							<span className="wt-t1">Revenue grew 22% this year.</span>
							<span className="wt-t2">Revenue grew 22%, led by new customers.</span>
						</p>
						<ul className="wt-lines">
							{LINES.map(([k, v], i) => (
								<li key={k} className={`wt-l wt-l${i + 1}`}>
									{k} <code>{v}</code>
								</li>
							))}
						</ul>
						<div className="wt-chat">
							<b>Chat</b>
							<p className="wt-ask">
								<span className="wt-type2">Make the headline say why.</span>
							</p>
							<div className="wt-card">
								<span>Slide 2 · headline</span>
								<span className="wt-apply wt-sw">
									<span className="wt-a1">Apply</span>
									<span className="wt-a2">Applied</span>
								</span>
							</div>
						</div>
					</div>
					<div className="wt-you">
						<b>Your screen</b>
						<span>Notes</span>
						<i />
						<i />
						<i />
						<span>Next slide</span>
						<span className="wt-nx">
							<i />
							<i />
							<i />
						</span>
					</div>
					<div className="wt-pv">
						<WaterfallSlide tag />
						<span className="wt-new">
							<span className="ico ico-plus" /> New slide
						</span>
						<span className="wt-them">
							Slide 2 of 6
							{[1, 1, 0, 0, 0, 0].map((on, i) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing, never reordered.
								<i key={i} className={on ? 'wt-on' : undefined} />
							))}
						</span>
					</div>
				</div>
				<i className="wt-ptr" />
			</div>
			<figcaption className="wt-cap">
				<ol className="wt-marks">
					{MARKS.map((m, i) => (
						<li key={m} className={`wt-m wt-m${i + 1}`}>
							{m}
						</li>
					))}
				</ol>
				<label htmlFor="wt-pause" className="wt-ctl">
					<span className="wt-ctl-on">Pause</span>
					<span className="wt-ctl-off">Play</span>
				</label>
			</figcaption>
		</figure>
	);
}
