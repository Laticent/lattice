// ONE CLOCK FOR BOTH HOSTS of player-host-parity.spec.ts. Mermaid draws a Gantt chart's "today" line at `new Date()`, so
// two exports of one deck, seconds apart, differ by a pixel whenever the line crosses a pixel between them (every 4 hours
// on mermaid-sketch-labels). The spec gives the Studio's page this script, and the CLI this file through NODE_OPTIONS,
// which gives the same script to every page the CLI opens. NODE_OPTIONS and not `node --require`: the CLI draws Mermaid in
// a Node process of its own (lib/plugins/host-bake.js), which inherits the environment only.
//
// Only `new Date()` is pinned. `Date.now()` still runs, because the export's waits measure their budgets with it.

const PIN = Date.UTC(2026, 2, 15, 12); // inside that chart's range, so its line is on the chart
const PIN_CLOCK = `(() => {
	const Real = Date;
	globalThis.Date = new Proxy(Real, { construct: (_t, args, self) => Reflect.construct(Real, args.length ? args : [${PIN}], self === globalThis.Date ? Real : self) });
})();`;

/** What the CLI's environment needs for its pages to read the pinned clock. */
const PIN_CLI_ENV = { PARITY_PIN_CLI_CLOCK: '1', NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --require ${JSON.stringify(__filename)}`.trim() };

module.exports = { PIN_CLI_ENV, PIN_CLOCK };

// In the CLI's processes, not in the spec that imports the two values above.
if (process.env.PARITY_PIN_CLI_CLOCK === '1') {
	const { CdpBrowserContext } = require('puppeteer');
	const { newPage } = CdpBrowserContext.prototype;
	CdpBrowserContext.prototype.newPage = async function (...args) {
		const page = await newPage.apply(this, args);
		await page.evaluateOnNewDocument(PIN_CLOCK); // each document and frame it loads next
		await page.evaluate(PIN_CLOCK); // the blank one it has, which setContent writes into
		return page;
	};
}
