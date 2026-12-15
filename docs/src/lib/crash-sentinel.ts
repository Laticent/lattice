/**
 * The Studio crash sentinel — a local flight recorder for the failure class no
 * in-page handler can ever catch.
 *
 * THE PROBLEM. "The Studio crashed and the page refreshed" is not a JavaScript
 * exception. When the tab's renderer process dies (out of memory, a GPU fault,
 * an OS kill) or the browser DISCARDS a backgrounded tab to reclaim memory, the
 * page's JS is already gone: `window.onerror` never fires, `unhandledrejection`
 * never fires, React's ErrorBoundary never runs, `beforeunload` never runs, and
 * the console is wiped by the reload that follows. Every reporting mechanism the
 * docs site has (ErrorBoundary, the chunk-load card, `console.error`) is a
 * SURVIVOR'S mechanism — it needs the page to still be alive. None of them can
 * see this.
 *
 * THE MECHANISM. The only thing that survives a renderer death is what was
 * written down BEFORE it. So this module keeps a small session record in
 * `localStorage`, rewritten on a 5s heartbeat, carrying a ring of breadcrumbs, a
 * coarse memory trajectory, main-thread stalls, and every error it saw. On a
 * clean exit (`pagehide`) the record is stamped `closed`. On the NEXT boot, a
 * record that was never closed is a session that ended without saying goodbye —
 * and that is the report.
 *
 * WHAT COUNTS AS AN ERROR HERE. Uncaught throws, unhandled rejections, resources
 * that failed to load — and, since the console became a source, everything
 * written to `console.error` too. That last one is not a nicety: `window.onerror`
 * sees only what nobody caught, while the failures worth diagnosing in this app
 * are usually caught, logged and degraded around. Reading "no errors recorded"
 * off a session that printed a stack trace before it died is what made the first
 * generation of this report unactionable. See the console patch in
 * `startCrashSentinel`.
 *
 * WHAT IT DOES NOT DO ANY MORE: interrupt, or record without being asked. There
 * is no boot toast — a backgrounded tab that the browser unloads is the ordinary,
 * blameless end of most sessions and is indistinguishable from a crash from in
 * here, so an announcement on every boot was mostly a false alarm, and a false
 * alarm on a schedule is how a real one gets ignored. The TELLING is a place the
 * author goes (Settings → Advanced → Error log), not a thing that finds them.
 * And RECORDING IS OPT-IN: `startCrashSentinel` is a no-op unless the author
 * turned it on. Only two things happen above that gate, and neither records —
 * latching the once-readable boot facts, and expiring old records.
 *
 * WHAT THIS CAN AND CANNOT PROVE. An unclosed record means "this session ended
 * without a clean unload". It does NOT prove a crash: a force-quit, a device
 * reboot, or a battery death look identical from in here. Two things sharpen it:
 *
 *   · TAB CONTINUITY — the live session id is mirrored into `sessionStorage`,
 *     which is scoped to the TAB and survives a crash-and-restore but not a new
 *     tab. If a boot finds the tab still pointing at an unclosed record, the same
 *     tab reloaded itself — the exact symptom being reported, and not something a
 *     force-quit produces.
 *   · THE FREEZE SIGNAL — the Page Lifecycle API's `freeze` fires when a
 *     backgrounded tab becomes discard-eligible. A record whose last state is
 *     frozen ended in a browser DISCARD, which also presents to the user as "it
 *     reloaded itself" but has a different cause (and a different fix) from an
 *     out-of-memory renderer crash.
 *
 * Everything below distinguishes what was OBSERVED from what is INFERRED, and
 * the report copy does too. A confident wrong diagnosis is worse than an honest
 * "ended unexpectedly, here is the trail".
 *
 * PRIVACY. Nothing leaves the browser. There is no endpoint, no beacon, no
 * server — consistent with the rest of the site (a static bundle with no request
 * path of its own; see lib/feedback-issue.ts). Breadcrumbs are LABELS, never
 * deck content: callers pass "inserted slide", not the slide. Reporting is an
 * explicit user action that hands a pre-filled GitHub issue to the user's own
 * account, which they read before submitting.
 *
 * THE CONSOLE IS THE ONE CHANNEL THIS MODULE DOES NOT CONTROL, and it is worth
 * being straight about rather than quietly hoping. A breadcrumb is written by a
 * caller who chose a label; a `console.error` argument is written by whoever
 * called it, including a third-party library that might print the input it choked
 * on. Three things bound it, and none of them is "it cannot happen": every
 * message is clipped to 300 characters and every stack to 1200 (see `noteError`);
 * nothing is ever transmitted, so the exposure is to this device unless the user
 * acts; and the report panel SHOWS the recorded error above the "Report on
 * GitHub" button, so the one path off the device runs through a human reading it
 * first. Audited when this landed: all eleven `console.error` calls in
 * `docs/src` log a label plus an Error — none passes deck text. Keep it that way;
 * if you must log a value, log its shape, not the value.
 *
 * The library half of that is NOT hypothetical, and the example is worth knowing
 * because it is in-tree: KaTeX runs in the Studio's own realm (not the preview
 * iframe) whenever a deck has math, and TeX's `\errmessage` macro passes the
 * author's own text straight to `console.error` — measured against the pinned
 * copy. So a deck can put its own words in this record. What bounds it is the
 * 300-character clip, the fact that nothing is transmitted, and the panel showing
 * the recorded error above the "Report on GitHub" button. What is NOT bounded is
 * the at-rest copy: like every other field here it sits in `localStorage` for up
 * to seven days, readable by any same-origin script, with no human in the loop.
 * That is the considered trade — a recorder that cannot see the console could not
 * report the failures people actually hit — and it is written down so the next
 * person weighs it rather than rediscovers it.
 *
 * COST. One `setInterval(1000)` that writes ~4-8KB every 5th tick, plus four
 * passive listeners. Records are capped, pruned to the newest few, and expire —
 * this must not become the storage-accumulation problem it exists to diagnose
 * (engineering/decisions/2026-07-21-storage-accumulation-diagnostic.md).
 */

export const RECORD_VERSION = 2; // bumped when `bfcached` was added and `closed` changed meaning

/** `localStorage` key prefix — one record per session. Prefixed `lattice-studio-` like every other Studio key. */
export const SESSION_PREFIX = 'lattice-studio-session-';
/** `sessionStorage` (TAB-scoped) mirror of the live session id — the tab-continuity signal. */
export const TAB_SESSION_KEY = 'lattice-studio-tab-session';
/**
 * Window event that opens the report panel. The panel is owned by StudioShell
 * (it holds the collected reports and their dismissal state) while the standing
 * entry point lives in the Workspace sheet, a sibling — so the two talk through
 * an event rather than a prop threaded across the whole shell.
 */
export const OPEN_CRASH_REPORT_EVENT = 'lattice:open-crash-report';
/**
 * Cross-tab wipe signal. Written-then-removed by `clearAllSessions` so every
 * OTHER Studio tab on this origin seals itself — see the `storage` listener.
 */
// NOT under SESSION_PREFIX — `sessionKeys()` scans by that prefix, so a signal
// key living under it would be read back as a (malformed) session record.
export const WIPE_SIGNAL_KEY = 'lattice-studio-wipe-signal';
/**
 * DURABLE record that a wipe happened, and when.
 *
 * `WIPE_SIGNAL_KEY` is written-then-removed, so it only reaches tabs that are
 * RUNNING at that instant. A tab that is frozen — parked in the back/forward
 * cache, or suspended by the Page Lifecycle API — is by definition not running
 * tasks, so it hears nothing. It later thaws believing all is well and its next
 * heartbeat writes its session straight back into storage. The user asked for
 * their data to be deleted and a record reappeared.
 *
 * A live event cannot solve that; only something the tab can READ when it wakes
 * can. So the wipe leaves a timestamp behind and every resume path compares it
 * against the one seen at boot.
 *
 * This key deliberately SURVIVES "Delete everything" — a wipe that erased its own
 * evidence could not defend against the next frozen tab. It holds a single epoch
 * millisecond: no deck content, no identifiers, nothing about what was deleted.
 * That is a considered exception to "erase everything", not an oversight.
 */
export const WIPE_MARK_KEY = 'lattice-studio-wiped-at';

/** Heartbeat period: how stale `lastBeat` can be on a healthy session. */
export const BEAT_MS = 5_000;
/** Watchdog tick — also the stall probe. */
const TICK_MS = 1_000;
/** A tick this late means the main thread was blocked for at least this long. */
const STALL_MS = 2_500;
/**
 * How stale another tab's record must be before this boot may call it ended.
 *
 * This was 90s, and 90s was wrong — the comment justifying it contained the
 * error. Chrome's intensive throttling gives a hidden tab roughly one timer
 * callback per MINUTE, and the original reasoning stopped there. But a callback
 * is a TICK, and `tick()` only writes a beat every fifth tick, so a healthy
 * hidden tab refreshes `lastBeat` about once every FIVE minutes. At 90s a
 * perfectly alive background tab was harvested as a crash — reproduced on the
 * real Studio, and it is the most ordinary way anyone uses this app (leave the
 * Studio open, work elsewhere, come back).
 *
 * The floor is therefore the throttled beat interval, not the throttled tick
 * interval: 60s × (BEAT_MS / TICK_MS) = 5 minutes. Doubled for headroom against
 * a machine that was briefly suspended or is simply slow. Records from THIS tab
 * skip the wait entirely (see `isSameTab`), so the case the user actually
 * reports — a tab that died and reloaded — is still detected in seconds; only
 * the cannot-prove-it-was-this-tab path waits.
 */
export const STALE_MS = 10 * 60_000;

const MAX_CRUMBS = 60;
const MAX_MEM_SAMPLES = 24;
/** Push a memory sample every N beats (5s × 6 = 30s of trajectory per sample). */
const MEM_EVERY_BEATS = 6;
/** Keep at most this many past records, newest first. */
const KEEP_RECORDS = 5;
/** Records older than this are dropped on boot, reported or not. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Heap fraction at or above which memory pressure is the leading explanation. */
export const MEM_PRESSURE = 0.85;

/**
 * A recording gap longer than this is a sleeping device, not a blocked thread.
 * Closing a laptop lid does not reliably fire `visibilitychange`, so on wake the
 * first tick sees the whole sleep as one late callback — and that used to be
 * reported as "the main thread froze for 28800.0s", and could become the verdict.
 */
const SLEEP_MS = 120_000;

/**
 * The `source` stamped on an error the recorder took off `console.error`.
 * Compared by value in `describeSession`, so it is a shared constant rather than
 * a string spelled twice.
 */
export const CONSOLE_SOURCE = 'console.error';
/**
 * How often a console error may force a write. `console.error` is cheap to call
 * and libraries call it in loops; persisting 4-8KB of JSON on every one would
 * make the recorder the stall it exists to observe.
 *
 * The worst case is a HEARTBEAT, not this interval: a suppressed write waits for
 * the next `persist()`, and the guaranteed one is `tick`'s every-5th-tick beat.
 * So a console error logged just after a write and followed immediately by a
 * crash can be lost for up to `BEAT_MS`. That is the price of not making the
 * recorder the stall, and it is stated rather than rounded down.
 */
const CONSOLE_PERSIST_MS = 1_000;

const CRUMB_MAX_CHARS = 180;
/** Context labels a report may carry. Caps the one field a caller controls the SHAPE of. */
const MAX_CONTEXT_KEYS = 12;

export type BreadcrumbKind =
	| 'boot'
	| 'action'
	| 'nav'
	| 'render'
	| 'error'
	| 'stall'
	| 'memory'
	| 'lifecycle';

export type Breadcrumb = {
	/** ms since the session started — a relative clock reads better in a timeline than 13-digit epochs. */
	t: number;
	k: BreadcrumbKind;
	m: string;
};

export type MemSample = { t: number; used: number; limit: number };

export type RecordedError = {
	message: string;
	stack?: string;
	source?: string;
	/** ms since the session started. */
	t: number;
	/** The script the browser named, when it named one. */
	file?: string;
	line?: number;
	/**
	 * The browser refused to say what threw: `"Script error."`, no file, no line,
	 * no stack. See `isOpaqueError` — this is a fact about VISIBILITY, and the
	 * report must say so rather than present the empty husk as a finding.
	 */
	opaque?: boolean;
};

/**
 * Identical errors, folded.
 *
 * The first real report from a phone listed the same `Script error.` six times
 * in the trail and summarized it as "6 error(s) recorded", which reads as six
 * distinct faults. It was one fault repeating. Grouping by message turns a wall
 * of noise into "×6, from +1.9s to +25.7s", which is the shape a human can
 * actually act on — and makes a genuinely varied error set visibly different
 * from a single stuck one.
 *
 * Deliberately carries no stack: the stacks live on `lastError`, and a ring of
 * them would multiply the record's size for a diminishing return.
 */
export type ErrorGroup = {
	message: string;
	/** How many times this message was seen. */
	n: number;
	/** ms since session start, first and last occurrence. */
	firstT: number;
	lastT: number;
	file?: string;
	line?: number;
	opaque?: boolean;
	/**
	 * Where it was seen — `window.onerror`, `unhandledrejection`, `console.error`,
	 * a React boundary. Load-bearing since the console became a source: an error
	 * the page CAUGHT, logged and survived reads very differently from one that
	 * went uncaught, and the report has to be able to say which.
	 */
	source?: string;
};

/** How many DISTINCT error messages a record keeps. Beyond this, only the count grows. */
export const MAX_ERROR_GROUPS = 6;

/**
 * Did the browser sanitize this error into an empty husk?
 *
 * When a script from another origin throws, browsers replace the message with
 * exactly `"Script error."` and blank the filename, line and stack, so the page
 * cannot read cross-origin source through its own error handler. The signature
 * is unmistakable, and recognizing it matters more than it looks: this page
 * loads NO cross-origin scripts — the static markup carries only same-origin
 * `/_astro/*.js` (checked against the deployed site), and the two scripts added
 * at RUNTIME are same-origin too: the engine bundle `ensureEngine` injects
 * (`load-engine.ts`) and the inline page scripts. The CDN URLs for Mermaid and
 * KaTeX go into the preview IFRAME's `srcdoc`, and an error inside an iframe
 * never reaches the parent's `window.onerror` — so they cannot be the source
 * either. With every path checked, an opaque error is
 * almost certainly NOT Studio code — it is an extension, a content blocker or
 * an injected script. Reporting it as one of "your" errors sends the reader
 * hunting through code that never ran.
 */
export function isOpaqueError(message: string, file?: string, stack?: string): boolean {
	return !file && !stack && /^script error\.?$/i.test(message.trim());
}

export type SessionRecord = {
	v: number;
	id: string;
	startedAt: number;
	lastBeat: number;
	/** Set on a clean `pagehide`. Its ABSENCE is the whole signal. */
	closed?: boolean;
	/** Set while the tab is frozen (discard-eligible); cleared on resume. */
	frozen?: boolean;
	/**
	 * Set when `pagehide` fired with `persisted` — the page went into the
	 * back/forward cache rather than being torn down. Cleared if it comes back.
	 * A record left in this state was evicted from that cache and never resumed,
	 * which is how an iOS tab eviction presents: Safari fires `pagehide` on
	 * backgrounding, so the ONLY trace of a reclaim there is this flag.
	 */
	bfcached?: boolean;
	/**
	 * Was the tab in the BACKGROUND at the last thing this recorder wrote?
	 *
	 * The most useful thing this module can know about an ending, and it went
	 * unrecorded for the whole first generation. A session whose last known state
	 * was hidden did not stop while anyone was looking at it: the browser unloaded
	 * a tab nobody was using, which every browser does on its own schedule and
	 * which is not a fault. Calling that "the Studio stopped unexpectedly" is how
	 * a diagnostic trains people to ignore it — which is exactly what happened.
	 *
	 * Optional, so a record written before this field reads as "not known to have
	 * been hidden" and keeps the older, more cautious wording. See `errorGroups`
	 * for why adding an optional field does not move `RECORD_VERSION`.
	 */
	hidden?: boolean;
	page: string;
	ua: string;
	/** How this document was entered — `reload` on a crash-restore. */
	nav?: string;
	/** Caller-supplied labels (deck title, slide count, posture). Never deck content. */
	context: Record<string, string>;
	crumbs: Breadcrumb[];
	mem: MemSample[];
	/** Highest `usedJSHeapSize` seen, and the limit it was measured against. */
	peakUsed?: number;
	memLimit?: number;
	lastError?: RecordedError;
	/**
	 * Distinct error messages, folded — see `ErrorGroup`. OPTIONAL on purpose:
	 * records written before this field existed simply lack it, and every reader
	 * falls back to `lastError`. That is why this change did NOT bump
	 * `RECORD_VERSION` — a version bump discards every record already sitting in a
	 * user's browser, which would have thrown away the very report that prompted
	 * this work. Bump only when new code would MISREAD an old record; adding an
	 * optional field it can ignore is not that.
	 */
	errorGroups?: ErrorGroup[];
	/** URLs that failed to LOAD (script/style/image), newest last. See `onCapturedError`. */
	failedLoads?: string[];
	errorCount: number;
	stallCount: number;
	longestStallMs: number;
};

/**
 * What the session ENDED AS — not what we think killed it.
 *
 * Two values, because only two things are actually knowable from inside a page:
 * the browser TOLD us it reclaimed the tab (`document.wasDiscarded`), or the
 * session simply stopped without closing cleanly. Everything else this module
 * observes — heap growth, an error, a freeze — is reported as a measured FACT
 * alongside, never promoted into a cause.
 *
 * The earlier design had five verdicts and named a cause. It was wrong in the
 * way that matters: `memory` tested the JS heap against `jsHeapSizeLimit`
 * (~4 GB on desktop), while a Studio tab dies from renderer memory that number
 * cannot see — so the canonical case, a slow leak, printed "no clear cause"
 * directly above its own "heap grew 9x" evidence. The browser does know the
 * real answer, and will only send it to a SERVER endpoint (verified: after a
 * real renderer crash, a page observing `ReportingObserver` type 'crash' on the
 * next load sees nothing). This site has no server by design, so the honest
 * move is to report what was measured and let the reader conclude.
 */
export type CrashEnding = 'reclaimed' | 'stopped';

/**
 * What THIS boot knows about the session it is judging. Both facts are readable
 * only at start-up, before the recorder overwrites its own tracks.
 */
export type ClassifyContext = {
	/** The tab-scoped mirror still named this record — the same tab came back. */
	sameTab: boolean;
	/**
	 * `document.wasDiscarded` on this load: the browser stating that THIS tab was
	 * previously discarded. Only meaningful together with `sameTab` — it describes
	 * the tab, so it can only speak for the record that tab was running.
	 */
	tabDiscarded?: boolean;
};

export type CrashReport = {
	id: string;
	record: SessionRecord;
	ending: CrashEnding;
	/** A factual headline — it names a reason only where the browser stated one. */
	headline: string;
	/** The browser itself stated the reason. Everything else is an observation. */
	confirmed: boolean;
	/** What was MEASURED, in plain sentences. No conclusions. */
	facts: string[];
	/** What the reader can actually DO next — see `describeSession`. */
	steps: string[];
	/** True when the SAME tab came back — the "it reloaded itself" case. */
	sameTab: boolean;
	startedAt: number;
	/** Last heartbeat — the closest thing to a time of death we have. */
	endedAt: number;
	durationMs: number;
};

// ─────────────────────────────────────────────────────────────────────────────
// Pure core — no storage, no globals. Everything below this line is unit-testable.
// ─────────────────────────────────────────────────────────────────────────────

const clip = (s: string, n = CRUMB_MAX_CHARS): string => {
	const flat = String(s ?? '').replace(/\s+/g, ' ').trim();
	return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat;
};

/** A blank record — exported shape used by both the recorder and the tests. */
export function newRecord(id: string, now: number, seed: Partial<SessionRecord> = {}): SessionRecord {
	return {
		v: RECORD_VERSION,
		id,
		startedAt: now,
		lastBeat: now,
		page: '',
		ua: '',
		context: {},
		crumbs: [],
		mem: [],
		errorCount: 0,
		stallCount: 0,
		longestStallMs: 0,
		...seed,
	};
}

/**
 * Is this record shaped like one of ours, and written by a version whose shape
 * we still understand?
 *
 * The first cut checked four fields and called itself a guard against "a
 * hand-edited or foreign value". It was not one, and the gap was severe rather
 * than academic: a record missing `mem` sailed through, `classifySession` then
 * dereferenced `rec.mem[rec.mem.length - 1]`, and the throw landed inside
 * StudioShell's MOUNT effect — where the island boundary replaced the entire
 * Studio with an error card, on every load, until the record aged out seven days
 * later. A diagnostic that bricks the app it diagnoses is the worst possible
 * failure, and it was reachable without touching devtools: this site is a PWA,
 * so a service-worker-cached older bundle can read records a newer one wrote
 * (and vice versa).
 *
 * So: check the VERSION — `RECORD_VERSION` existed from the start and was
 * written but never read, which is the whole reason a shape change could go
 * undetected — and check every field the readers actually dereference. Anything
 * else is discarded as unreadable rather than trusted; `readRecord` drops it.
 */
export function isSessionRecord(v: unknown): v is SessionRecord {
	if (!v || typeof v !== 'object') return false;
	const r = v as Partial<SessionRecord>;
	// A record from a future/older shape is not ours to interpret.
	if (r.v !== RECORD_VERSION) return false;
	if (typeof r.id !== 'string' || !r.id) return false;
	if (!Number.isFinite(r.startedAt) || !Number.isFinite(r.lastBeat)) return false;
	// Every collection a reader walks unguarded must actually be walkable.
	if (!Array.isArray(r.crumbs) || !Array.isArray(r.mem)) return false;
	if (!r.context || typeof r.context !== 'object' || Array.isArray(r.context)) return false;
	// Context VALUES are rendered as React children — a non-string is "Objects are
	// not valid as a React child", i.e. the whole island down.
	for (const v of Object.values(r.context)) if (typeof v !== 'string') return false;
	// The counters `classifySession` formats.
	if (!Number.isFinite(r.errorCount) || !Number.isFinite(r.stallCount) || !Number.isFinite(r.longestStallMs)) return false;
	// `lastError` is rendered as a React child by the panel and formatted into the
	// issue body. `lastError: 'a string'` and `{ message: {…} }` both passed —
	// `.message` on the first is undefined, and the second is an object React
	// refuses. `t` is arithmetic in `describeSession`, so a missing one printed
	// `+NaN:NaN` into a public issue.
	if (r.lastError !== undefined) {
		const e = r.lastError as Partial<RecordedError>;
		if (!e || typeof e !== 'object' || typeof e.message !== 'string' || !Number.isFinite(e.t)) return false;
		if (e.stack !== undefined && typeof e.stack !== 'string') return false;
		if (e.source !== undefined && typeof e.source !== 'string') return false;
	}
	// `page` and `ua` are REQUIRED fields that no version of this guard checked,
	// and both render straight into the panel's "What gets shared" table as React
	// children — so a non-string in either throws exactly like `mem: [null]` and
	// `crumbs[].k` did before it. Found by a red-team pass that built a record the
	// guard approved and the panel died on. Three fields had been fixed one at a
	// time; checking the whole rendered surface at once is what finally stopped it.
	if (typeof r.page !== 'string' || typeof r.ua !== 'string') return false;
	if (r.nav !== undefined && typeof r.nav !== 'string') return false;
	// THE NEW OPTIONAL FIELDS GET THE SAME TREATMENT AS THE OLD ONES. They are
	// optional so an older record still reads (which is why RECORD_VERSION did not
	// move), but "optional" is about ABSENCE — a field that IS present and the
	// wrong shape is the exact failure this guard exists for, and both of these
	// reach a reader that dereferences them: `failedLoads` is rendered straight as
	// React children by the report sheet, and a non-string there throws inside
	// StudioShell's island and replaces the whole Studio with an error card. That
	// has now shipped twice, one field over each time; this is the third field and
	// it is not going to be the third time.
	if (r.failedLoads !== undefined) {
		if (!Array.isArray(r.failedLoads) || r.failedLoads.some((u) => typeof u !== 'string')) return false;
	}
	if (r.errorGroups !== undefined) {
		if (!Array.isArray(r.errorGroups)) return false;
		for (const g of r.errorGroups) {
			if (!g || typeof g !== 'object' || typeof g.message !== 'string') return false;
			// `firstT`/`lastT` are formatted by `stamp()`, which turns a missing value
			// into "NaNh NaNm" — printed, unnoticed, into a PUBLIC GitHub issue.
			if (!Number.isFinite(g.n) || !Number.isFinite(g.firstT) || !Number.isFinite(g.lastT)) return false;
			// `source` is concatenated into a rendered fact, so it gets the same
			// treatment as every other field a reader touches.
			if (g.source !== undefined && typeof g.source !== 'string') return false;
		}
	}
	// Drives which headline the report carries, so a non-boolean would decide the
	// wording by truthiness rather than by evidence.
	if (r.hidden !== undefined && typeof r.hidden !== 'boolean') return false;
	// A timestamp that `new Date().toISOString()` would throw on is not evidence.
	if (Math.abs(r.startedAt as number) > 8.64e15 || Math.abs(r.lastBeat as number) > 8.64e15) return false;
	// Crumb shape — `formatCrashReport` calls `c.k.padEnd`, which a numeric `k` fails.
	for (const c of r.crumbs) {
		if (!c || typeof c !== 'object' || typeof c.k !== 'string' || typeof c.m !== 'string' || !Number.isFinite(c.t)) return false;
	}
	// MEM ELEMENTS TOO. The first hardening pass validated crumbs and stopped —
	// and `mem: [null]` still sailed through to `formatCrashReport`, which
	// dereferences `.limit` on the last sample. That throw renders from the sheet's
	// useMemo, so it took the whole Studio down exactly like the bug this guard was
	// written to close, one field over.
	for (const m of r.mem) {
		if (!m || typeof m !== 'object' || !Number.isFinite(m.t) || !Number.isFinite(m.used) || !Number.isFinite(m.limit)) return false;
	}
	return true;
}

/**
 * Did this session end without a clean unload — and may THIS boot say so yet?
 *
 * `sameTab` short-circuits the staleness wait: the tab-scoped mirror can only
 * point at a record written by this very tab, so there is no live second tab to
 * mistake for a corpse.
 */
export function isUncleanEnd(rec: SessionRecord, now: number, sameTab: boolean): boolean {
	// A record closed INTO the page cache that never resumed was evicted, not
	// exited — and only the tab it belonged to can tell the difference, because
	// coming back at all is what would have cleared the flag. This is the iOS
	// reclaim path; without it Safari's backgrounding `pagehide` made the most
	// common mobile "it reloaded itself" invisible.
	if (rec.closed && rec.bfcached && sameTab) return true;
	if (rec.closed) return false;
	// A record from the future (clock change, an edited value) is not evidence.
	if (rec.lastBeat > now + BEAT_MS) return false;
	return sameTab || now - rec.lastBeat > STALE_MS;
}


const mb = (bytes: number): string => `${Math.round(bytes / 1_048_576)} MB`;

export function describeSession(rec: SessionRecord, ctx: boolean | ClassifyContext): { ending: CrashEnding; headline: string; confirmed: boolean; facts: string[]; steps: string[] } {
	const { sameTab, tabDiscarded = false } = typeof ctx === 'boolean' ? { sameTab: ctx, tabDiscarded: false } : ctx;
	const facts: string[] = [];
	const endT = rec.lastBeat - rec.startedAt;
	const last = rec.mem[rec.mem.length - 1];
	const first = rec.mem[0];

	// ── WHAT FAILED COMES FIRST. The order of this list is not cosmetic. The
	// earlier version opened with a memory paragraph that EVERY report carries and
	// pushed the one line naming a broken function down past it — so the only
	// sentence a reader could act on arrived after two they could not. Errors and
	// missing files lead now; the ambient measurements follow as background.
	//
	// ERRORS. Report them and when; do not rank them. Grouped, and split by
	// whether the browser actually let us SEE the error — six copies of an opaque
	// `Script error.` presented as "6 error(s) recorded" is a wall of noise that
	// reads as six Studio faults, which is what the first real report looked like.
	const groups = Array.isArray(rec.errorGroups) ? rec.errorGroups.filter((g) => g && typeof g.message === 'string' && Number.isFinite(g.n)) : [];
	const opaqueGroups = groups.filter((g) => g.opaque);
	const realGroups = groups.filter((g) => !g.opaque);
	const opaqueCount = opaqueGroups.reduce((n, g) => n + g.n, 0);
	for (const g of realGroups) {
		const at = g.n > 1 ? `${g.n}x, from ${stamp(g.firstT)} to ${stamp(g.lastT)} into the session` : `at ${stamp(g.firstT)} into the session`;
		// WHERE IT WAS SEEN, when that changes what it means. An error the page
		// caught, logged and carried on from is a different animal from one that went
		// uncaught, and now that the console is a source the report has to say which
		// — otherwise a logged-and-handled warning reads as the thing that killed the
		// tab. Silent for the uncaught paths, which are the assumed case.
		const seen = g.source === CONSOLE_SOURCE ? ' — logged to the console; the page kept running' : '';
		facts.push(`Error (${at}): ${g.message}${g.file ? ` — ${g.file}${g.line ? `:${g.line}` : ''}` : ''}${seen}`);
	}
	if (opaqueCount) {
		// CALIBRATED, not confident. The reasoning is in `isOpaqueError`: this page
		// serves only same-origin scripts, so a same-origin throw would have carried
		// a message and a stack. That makes a browser extension the likeliest source
		// — likeliest, not certain, which is what the wording has to convey.
		facts.push(
			`${opaqueCount} error(s) the browser would not describe — reported only as "Script error." with no file, line or stack. That is what a browser shows for a script it will not let the page read, and the Studio's own scripts are not in that category, so these most likely came from a browser extension or an injected script rather than from the Studio.`,
		);
	}
	// THE CAP IS DECLARED, NOT HIDDEN. `noteError` keeps six distinct messages and
	// counts the rest, and a report printing six while the counter said 200 would
	// read as "six errors" — the same wall-of-noise misreading that grouping was
	// introduced to fix.
	const listed = groups.reduce((n, g) => n + g.n, 0);
	if (groups.length && rec.errorCount > listed) {
		facts.push(`${rec.errorCount - listed} further error(s) were recorded whose messages are not listed here — this report keeps the first ${MAX_ERROR_GROUPS} distinct messages and counts the rest.`);
	}
	if (!groups.length && rec.lastError) {
		// A record written before errors were grouped. Read it the old way rather
		// than showing nothing.
		const gap = Math.max(0, Math.round((endT - rec.lastError.t) / 1000));
		facts.push(`${rec.errorCount} error(s) recorded; the last one ${gap}s before the end: ${rec.lastError.message}`);
	}
	if (Array.isArray(rec.failedLoads) && rec.failedLoads.length) {
		facts.push(`${rec.failedLoads.length} file(s) failed to load — starting with ${rec.failedLoads[0]}. A file the page needs going missing mid-session is usually a deploy landing under an open tab, or a blocked request.`);
	}

	// ── HOW IT ENDED. `wasDiscarded` is the browser answering; everything else
	// is us observing that it stopped.
	// FOUR DIFFERENT STRENGTHS OF EVIDENCE, and they must not share a sentence.
	// `wasDiscarded` is the browser stating it reclaimed the tab. `bfcached` is
	// only "the page went into the back/forward cache and never came back" — and a
	// page leaves that cache for several reasons that are not memory at all (entry
	// limits, timeouts, `no-store`, a held lock). `frozen` is the browser saying
	// the tab had become discard-ELIGIBLE. And `hidden` is the weakest of all:
	// merely that nobody was looking. Printing "closed this tab to free memory"
	// for any of the last three would re-commit the overclaim this design removed,
	// so each says only what it actually knows.
	const confirmedDiscard = sameTab && tabDiscarded;
	const evicted = !!rec.bfcached && sameTab && !confirmedDiscard;
	const parked = !confirmedDiscard && !evicted && !!rec.frozen;
	/**
	 * THE ORDINARY CASE, and the one that made this whole report untrustworthy: a
	 * tab left in the background long enough for the browser to unload it. Nothing
	 * crashed, nobody lost anything, and every earlier generation of this code
	 * announced it as "The Studio stopped unexpectedly" — reported from a real
	 * phone as a crash notice appearing where there had been no crash.
	 */
	const background = !confirmedDiscard && !evicted && !parked && rec.hidden === true;
	if (confirmedDiscard) facts.push('The browser reports that it reclaimed this tab to free memory (`document.wasDiscarded` was set on the next load).');
	else if (evicted) facts.push('The tab went into the browser\'s page cache when you switched away and was dropped rather than resumed. Browsers do that under memory pressure, but also on cache limits and timeouts — this does not say which.');
	else if (parked) facts.push('The browser had frozen this tab in the background — its own signal that the tab had become a candidate to unload — and it never resumed.');
	else if (background) facts.push('The tab was in the background when the recording stopped. Browsers unload a backgrounded tab on their own schedule to reclaim memory, and from inside the page that is indistinguishable from a crash — so an ordinary unload is the likeliest reading of this one.');

	// ── MEMORY: lead with GROWTH, which is the informative number, not the
	// fraction of a limit the tab never reaches. A tab dies from renderer memory
	// (DOM, the preview iframe, workers, export buffers) that `usedJSHeapSize`
	// does not count, so "92% of the limit" essentially never happens while
	// "grew 9x in 40 minutes" happens every time there is a leak.
	// Captured, not merely printed: the steps below have to know whether the heap
	// was doing something interesting, or they end up telling the reader to ignore
	// a report whose own facts show a 9x rise.
	let memoryLooksInteresting = false;
	if (last && first && last.t > first.t) {
		const growth = first.used > 0 ? last.used / first.used : 1;
		const line = `Memory went from ${mb(first.used)} to ${mb(last.used)} over ${stamp(last.t - first.t)}`;
		facts.push(growth >= 1.5 ? `${line} — a ${growth.toFixed(1)}x rise.` : `${line}.`);
		memoryLooksInteresting = growth >= 1.5;
	} else if (last) {
		facts.push(`Memory was ${mb(last.used)} at the last reading.`);
	} else {
		facts.push('No memory readings — this browser does not expose them (Safari and Firefox do not).');
	}
	if (last?.limit && last.used / last.limit >= MEM_PRESSURE) {
		facts.push(`The JavaScript heap was near this browser's own ceiling (${mb(last.used)} of ${mb(last.limit)}).`);
		memoryLooksInteresting = true;
	}

	// ── FREEZES. A gap longer than any credible task is a sleeping device, not a
	// blocked thread — saying "the main thread froze for 8 hours" of a closed
	// laptop lid is simply false, and it used to be able to become the verdict.
	if (rec.stallCount) {
		const longest = rec.longestStallMs;
		facts.push(
			longest >= SLEEP_MS
				? `A ${stamp(longest)} gap in recording — almost certainly the device sleeping, not a freeze.`
				: `The page froze for up to ${(longest / 1000).toFixed(1)}s (${rec.stallCount} time(s)).`,
		);
	}

	// ── WHOSE TAB. Stated as what it is: a signal about identity, not a cause.
	facts.push(
		sameTab
			? 'The same tab came back, so it was not closed and reopened by hand.'
			: 'A different tab or a later visit — this session may also have ended with a force-quit, a shutdown, or a lost device.',
	);

	// ── WHAT TO DO. The first real report was answered with "what am I supposed to
	// do with this?" — a fair question, and a defect in the report rather than in
	// the reader. Facts without a next step are a puzzle handed to someone who did
	// not ask for one. Every line below is tied to something actually observed in
	// THIS record; there is no generic advice, and when the honest answer is "this
	// cannot be narrowed from here", it says that instead of inventing a task.
	const steps: string[] = [];
	if (realGroups.length) {
		steps.push('Report this on GitHub — the error above names the code that failed, which is the part we can act on directly.');
	}
	if (Array.isArray(rec.failedLoads) && rec.failedLoads.length) {
		steps.push('Reload the page once. A file that failed to load is usually a stale tab left behind by a deploy, and a reload fetches the current set.');
	}
	// THE MOST COMMON ANSWER IS "nothing", AND IT HAS TO BE SAYABLE. A report whose
	// every branch hands out a chore teaches its reader that the report is noise.
	//
	// TWO EXCLUSIONS, both earned in review. `confirmedDiscard` is NOT in this
	// branch: the browser stating it reclaimed the tab to free memory is the single
	// highest-value signal this recorder can produce, and answering it with
	// "nothing to do — normal behavior on every browser" both discouraged the one
	// report worth having and contradicted the fact printed two lines above it.
	// And a background unload whose heap had been climbing is not the ordinary case
	// either, whatever the ending says.
	if ((evicted || parked || background) && !memoryLooksInteresting) {
		steps.push(
			realGroups.length
				? 'Beyond that error, there is nothing to fix here: the browser unloaded a tab that was in the background, which it is entitled to do. Your decks were already saved on this device.'
				: 'Nothing to do. The browser unloaded a tab that was in the background — normal behavior on every browser, and your decks were already saved on this device. This is worth reporting only if it happens while you are actually working in the Studio.',
		);
	} else if (confirmedDiscard || memoryLooksInteresting) {
		steps.push(
			memoryLooksInteresting
				? 'Report this on GitHub, with the memory figures above. A heap that climbs through a session is the one thing here we can chase directly, and it is the likeliest reason a browser takes a tab back.'
				: 'Report this on GitHub. The browser stated outright that it reclaimed this tab to free memory, which is a stronger signal than most reports carry — the deck, and how long it had been open, are what we need alongside it.',
		);
	}
	if (!rec.mem.length && !background && !evicted && !parked && !confirmedDiscard) {
		// The iOS/Firefox case. Saying "no memory readings" and stopping is what
		// made the report feel inert. Not offered for a plain background unload —
		// asking someone to reproduce an ordinary tab unload in a second browser is
		// the busywork this section exists to avoid.
		steps.push(
			'If this keeps happening, open the same deck in Chrome or Edge once and let it run. Those browsers report memory to the page and this one does not, so a repeat there would show whether memory was climbing — which is the single thing this report cannot tell you on this browser.',
		);
	}
	if (opaqueCount && !realGroups.length) {
		steps.push('If you use a content blocker or browser extension here, try once with it off. The errors recorded were ones the browser would not let the page read, which is what an extension\'s own scripts look like from in here.');
	}
	if (rec.stallCount && rec.longestStallMs < SLEEP_MS) {
		steps.push('The freeze above is worth reporting with the deck attached — a reproducible stall is something we can profile.');
	}
	if (!steps.length) {
		steps.push('There is nothing here to act on yet: the session ended without leaving a distinguishing mark. If it happens again, the next report plus this one is a pattern, and two reports are worth filing together.');
	}

	return {
		ending: confirmedDiscard || evicted || parked ? 'reclaimed' : 'stopped',
		// Factual in all four branches. Only the first names a reason, because only
		// the first has the browser's word for it — and the last two are worded to
		// keep an ordinary background unload from reading as a crash, which is the
		// misreport that cost this feature its credibility.
		headline: confirmedDiscard
			? 'The browser reclaimed this tab to free memory'
			: evicted || parked
				? 'The browser unloaded this tab in the background'
				: background
					? 'The Studio stopped while the tab was in the background'
					: 'The Studio stopped unexpectedly',
		/** True only where the browser itself stated the reason. Drives the caveat. */
		confirmed: confirmedDiscard,
		facts,
		steps,
	};
}

/** The headline for a report row — already factual, computed by `describeSession`. */
export function crashReportTitle(report: CrashReport): string {
	return report.headline;
}

const stamp = (ms: number): string => {
	const s = Math.max(0, Math.round(ms / 1000));
	if (s < 60) return `${s}s`;
	const m = Math.floor(s / 60);
	return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
};

/**
 * How far into the session a breadcrumb sits. Sub-minute keeps tenths (the scale
 * a stall is read at); past that it becomes an elapsed clock, because a long
 * session's trail rendered as `+3140.0s` is a number nobody converts in their
 * head — and long sessions are exactly the ones that end in an out-of-memory
 * report. Shared by the panel and the markdown so the two never disagree.
 */
export function elapsedLabel(ms: number): string {
	const total = Math.max(0, Math.round(ms / 1000));
	if (total < 60) return `+${(Math.max(0, ms) / 1000).toFixed(1)}s`;
	const s = total % 60;
	const m = Math.floor(total / 60) % 60;
	const h = Math.floor(total / 3600);
	const pad = (n: number) => String(n).padStart(2, '0');
	return h ? `+${h}:${pad(m)}:${pad(s)}` : `+${m}:${pad(s)}`;
}

/**
 * The whole report as markdown — one artifact for the clipboard AND for the
 * GitHub issue body, so what the user reads is byte-identical to what they post.
 */
export function formatCrashReport(report: CrashReport): string {
	const r = report.record;
	const lines: string[] = [];
	lines.push(`### Studio session ended unexpectedly — ${crashReportTitle(report)}`);
	lines.push('');
	lines.push(`- **Ended as:** ${report.ending === 'reclaimed' ? 'the browser reclaimed the tab' : 'stopped without closing cleanly'}`);
	lines.push(`- **Started:** ${new Date(report.startedAt).toISOString()}`);
	lines.push(`- **Last heartbeat:** ${new Date(report.endedAt).toISOString()} (ran ${stamp(report.durationMs)})`);
	lines.push(`- **Page:** ${r.page || '(unknown)'}`);
	if (r.nav) lines.push(`- **Entered by:** ${r.nav}`);
	lines.push(`- **Browser:** ${r.ua || '(unknown)'}`);
	for (const [k, v] of Object.entries(r.context)) if (v) lines.push(`- **${k}:** ${v}`);
	lines.push('');
	lines.push('**What was measured**');
	lines.push('');
	for (const f of report.facts) lines.push(`- ${f}`);
	if (report.steps.length) {
		lines.push('');
		lines.push('**What the reporter was told to try**');
		lines.push('');
		for (const s of report.steps) lines.push(`- ${s}`);
	}
	if (Array.isArray(r.failedLoads) && r.failedLoads.length) {
		lines.push('');
		lines.push('**Files that failed to load**');
		lines.push('');
		lines.push('```');
		for (const u of r.failedLoads) lines.push(u);
		lines.push('```');
	}
	if (r.mem.length) {
		lines.push('');
		lines.push(`**Heap trajectory** (limit ${mb(r.memLimit ?? r.mem[r.mem.length - 1].limit)}, peak ${mb(r.peakUsed ?? 0)})`);
		lines.push('');
		lines.push('```');
		for (const m of r.mem) lines.push(`${elapsedLabel(m.t).padStart(9)}  ${mb(m.used).padStart(7)}  ${Math.round((m.used / (m.limit || 1)) * 100)}%`);
		lines.push('```');
	}
	if (r.lastError) {
		lines.push('');
		lines.push(`**Last error** (at ${elapsedLabel(r.lastError.t)}${r.lastError.source ? `, ${r.lastError.source}` : ''})`);
		lines.push('');
		lines.push('```');
		lines.push(r.lastError.message);
		if (r.lastError.stack) lines.push(r.lastError.stack);
		lines.push('```');
	}
	lines.push('');
	lines.push('**Trail** (most recent last)');
	lines.push('');
	lines.push('```');
	if (r.crumbs.length) for (const c of r.crumbs) lines.push(`${elapsedLabel(c.t).padStart(9)}  ${c.k.padEnd(9)} ${c.m}`);
	else lines.push('(no breadcrumbs recorded)');
	lines.push('```');
	return lines.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// Storage — every access defended. A storage-blocked browser (private mode, a
// disabled-cookies profile) must degrade to "no recording", never to a throw on
// the Studio's boot path.
// ─────────────────────────────────────────────────────────────────────────────

function safeGet(store: Storage | undefined, key: string): string | null {
	try {
		return store?.getItem(key) ?? null;
	} catch {
		return null;
	}
}

function safeSet(store: Storage | undefined, key: string, value: string): boolean {
	try {
		store?.setItem(key, value);
		return true;
	} catch {
		return false;
	}
}

function safeRemove(store: Storage | undefined, key: string): void {
	try {
		store?.removeItem(key);
	} catch {
		/* storage unavailable */
	}
}

const ls = (): Storage | undefined => {
	try {
		return globalThis.localStorage;
	} catch {
		return undefined;
	}
};
const ss = (): Storage | undefined => {
	try {
		return globalThis.sessionStorage;
	} catch {
		return undefined;
	}
};

/**
 * The Workspace settings blob, and the field inside it that governs this module.
 *
 * SPELLED HERE RATHER THAN IMPORTED, deliberately. This module runs from a
 * HOISTED page script that must be up before the engine bundle is even fetched,
 * and `studio-store.ts` is the React-side workspace store — importing it to read
 * one boolean would pull the store into that script for no gain. The cost of the
 * duplication is drift, so the drift is what the test pins:
 * `crash-sentinel.test.ts` imports BOTH and asserts the key, the field name and
 * the fail-closed reading agree.
 */
const SETTINGS_KEY = 'lattice-studio-settings';
const CRASH_SETTING = 'crashReports';

/**
 * May this browser record at all?
 *
 * OFF UNLESS EXPLICITLY ON. The comparison is `=== true` and not a truthy test,
 * because this flag has a safe direction: a corrupted value, a hand-edited
 * profile, a settings blob written by an older build that never had the field, a
 * storage read that throws in a locked-down browser — every one of those must
 * land on "do not record". The whole module is downstream of this answer: no
 * interval, no listeners, no console patch, not a byte written.
 */
export function crashRecordingEnabled(): boolean {
	const raw = safeGet(ls(), SETTINGS_KEY);
	if (!raw) return false;
	try {
		return (JSON.parse(raw) as Record<string, unknown> | null)?.[CRASH_SETTING] === true;
	} catch {
		return false; // unparseable settings are not consent
	}
}

/** Every session key currently in `localStorage`, oldest-started first. */
function sessionKeys(): string[] {
	const store = ls();
	if (!store) return [];
	const keys: string[] = [];
	try {
		for (let i = 0; i < store.length; i++) {
			const k = store.key(i);
			if (k?.startsWith(SESSION_PREFIX)) keys.push(k);
		}
	} catch {
		return [];
	}
	return keys;
}

function readRecord(key: string): SessionRecord | null {
	const raw = safeGet(ls(), key);
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw);
		return isSessionRecord(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

/**
 * Drop expired and surplus records. Called on every boot so the recorder can
 * never become an unbounded writer — the failure mode of every "just log it
 * locally" diagnostic.
 */
export function pruneSessions(now: number, keepId?: string): void {
	const records: SessionRecord[] = [];
	for (const k of sessionKeys()) {
		const rec = readRecord(k);
		if (!rec) {
			safeRemove(ls(), k); // unparseable — it can only take up room
			continue;
		}
		if (rec.id === keepId) continue;
		if (now - rec.startedAt > MAX_AGE_MS) {
			safeRemove(ls(), SESSION_PREFIX + rec.id);
			continue;
		}
		records.push(rec);
	}
	// KEEP THE EVIDENCE, NOT MERELY THE NEWEST. Sorting by recency alone deleted
	// crash records preferentially in a crash loop — every reload mints a fresh
	// (clean) record, so the one that mattered fell past the cap within five
	// loads. Worse since STALE_MS became 10 minutes: a non-same-tab crash is not
	// even ELIGIBLE to be reported for ten minutes, and six ordinary boots inside
	// that window used to erase it before the user could ever see it. Rank by
	// worth first — an unclean record outlives a clean one — and only then by
	// recency. (There used to be a middle tier for records the boot toast had
	// already announced; the toast is gone, so nothing writes that flag and the
	// tier went with it.)
	const worth = (r: SessionRecord) => (r.closed && !r.bfcached ? 0 : 1);
	records.sort((a, b) => worth(b) - worth(a) || b.startedAt - a.startedAt);
	for (const rec of records.slice(KEEP_RECORDS)) safeRemove(ls(), SESSION_PREFIX + rec.id);
}

/**
 * The wipe mark this document last saw. Set at boot and after every check, so a
 * resume compares against what THIS tab knew, not against nothing.
 */
let seenWipeMark: string | null = null;

/**
 * Did a privacy wipe happen while this document was not running?
 *
 * Called on every path where a frozen or cached document comes back to life. If
 * the durable mark has changed since this tab last looked, another tab wiped the
 * data in the interval — so this tab seals itself and scrubs what it is holding,
 * exactly as it would have done had it been awake to hear the event.
 *
 * @returns true if a wipe was detected (and applied).
 */
function catchUpOnWipe(): boolean {
	let mark: string | null = null;
	try {
		mark = ls()?.getItem(WIPE_MARK_KEY) ?? null;
	} catch {
		return false; // storage unreadable — no evidence either way, so no action
	}
	if (mark === seenWipeMark) return false;
	seenWipeMark = mark;
	if (mark === null) return false; // the mark was cleared, not set — not a wipe
	sealed = true;
	if (live) {
		live.crumbs.length = 0;
		live.mem.length = 0;
		live.context = {};
		live.lastError = undefined;
		live.errorGroups = undefined;
		live.failedLoads = undefined;
		live.errorCount = 0;
	}
	safeRemove(ls(), SESSION_PREFIX + (liveId ?? ''));
	return true;
}

// Captured at start(), BEFORE the tab mirror is overwritten — this is the only
// moment the previous tab session id is still readable.
let priorTabSessionId: string | null = null;
let liveId: string | null = null;
/**
 * `document.wasDiscarded` as read at start-up — the browser's own verdict that
 * this tab was discarded and is now being restored. Latched here because the flag
 * describes the LOAD, and everything downstream runs later.
 */
let priorTabDiscarded = false;
/**
 * How THIS document was entered, latched at start-up. Load-bearing for tab
 * continuity — see `isSameTab`.
 */
let bootNavType = '';

/**
 * Did the SAME tab come back, or is this a COPY of another tab's session?
 *
 * The mirror alone is not proof, and the original code said it was: per spec, a
 * browsing context created BY another one inherits a COPY of its session
 * storage. Verified in this repo's own Chromium — `window.open` (and Chrome's
 * "Duplicate tab") carries the mirror across, while an independently-opened tab
 * does not. So duplicating a Studio tab produced a confident crash report about
 * a session still running in the window next door, and offered a Discard button
 * that deleted the LIVE tab's record.
 *
 * The navigation type separates them. A tab that died and came back — the case
 * this signal exists to catch — is entered by `reload`; Chromium reloads the
 * page after a renderer kill, and a user recovering a dead tab reloads it too. A
 * duplicate or a `window.open` is entered by `navigate`, and inherits the mirror
 * without ever having owned the session.
 *
 * Residual, stated rather than hidden: a browser "restore previous session" can
 * replay both the mirror and a reload-shaped navigation, so a force-quit
 * followed by session restore can still read as same-tab. That is why the
 * same-tab copy no longer claims a crash outright — it reports that the tab came
 * back, and leaves the cause to the trail.
 */
function isSameTab(rec: SessionRecord): boolean {
	if (!priorTabSessionId || rec.id !== priorTabSessionId) return false;
	return bootNavType === 'reload';
}


/**
 * Every past session that ended without a clean unload, newest first. The live
 * session is excluded by id; a still-running SECOND TAB is excluded by the
 * staleness rule in `isUncleanEnd`.
 */
export function collectCrashReports(now: number): CrashReport[] {
	const out: CrashReport[] = [];
	// PER-RECORD try/catch, plus the guard in `isSessionRecord`. Belt and braces
	// on purpose: this runs inside StudioShell's mount effect, so ANY throw here
	// unmounts the whole island into the boundary's error card — measured, on the
	// real Studio, from a single malformed record. A crash reporter that can take
	// down the app it reports on is worse than no crash reporter, so one
	// unreadable record must cost exactly that record, never the Studio.
	for (const k of sessionKeys()) {
		try {
			const rec = readRecord(k);
			if (!rec || rec.id === liveId) continue;
			const sameTab = isSameTab(rec);
			if (!isUncleanEnd(rec, now, sameTab)) continue;
			const { ending, headline, confirmed, facts, steps } = describeSession(rec, { sameTab, tabDiscarded: priorTabDiscarded });
			out.push({
				id: rec.id,
				record: rec,
				ending,
				headline,
				confirmed,
				facts,
				steps,
				sameTab,
				startedAt: rec.startedAt,
				endedAt: rec.lastBeat,
				durationMs: Math.max(0, rec.lastBeat - rec.startedAt),
			});
		} catch {
			// Unreadable in a way the guard did not anticipate — drop the record so
			// it cannot poison every future boot too.
			safeRemove(ls(), k);
		}
	}
	return out.sort((a, b) => b.endedAt - a.endedAt);
}

/** Forget one report (the user read it, or filed it). */
export function dismissCrashReport(id: string): void {
	safeRemove(ls(), SESSION_PREFIX + id);
}

/** Forget every stored session but the live one — the Workspace → Crash reports action. */
export function clearCrashReports(): void {
	for (const k of sessionKeys()) {
		if (liveId && k === SESSION_PREFIX + liveId) continue;
		safeRemove(ls(), k);
	}
}

/** One folded error, as a line of the error log. */
function errorLogLine(g: ErrorGroup): string {
	const where = g.file ? ` (${g.file}${g.line ? `:${g.line}` : ''})` : '';
	const when = g.n > 1 ? `${elapsedLabel(g.firstT)} to ${elapsedLabel(g.lastT)}` : elapsedLabel(g.firstT);
	const source = g.source ? ` [${g.source}]` : '';
	const opaque = g.opaque ? ' (the browser hid the details: likely not Studio code)' : '';
	return `  ×${g.n} ${g.message}${where}${source} ${when}${opaque}`;
}

/** One session of the error log, and how many errors it holds. */
function errorLogSession(r: SessionRecord): { lines: string[]; errors: number } {
	const ended = r.id === liveId ? 'running now' : r.closed ? 'closed cleanly' : 'ended without closing';
	const lines = [`Session started ${new Date(r.startedAt).toISOString()}, ran ${stamp(Math.max(0, r.lastBeat - r.startedAt))}, ${ended}${r.page ? `, ${r.page}` : ''}`];
	const groups = Array.isArray(r.errorGroups) ? r.errorGroups : [];
	const failed = r.failedLoads ?? [];
	if (!groups.length && !r.lastError && !failed.length) return { lines: [...lines, '  No errors.'], errors: 0 };
	lines.push(...groups.map(errorLogLine));
	let errors = groups.reduce((n, g) => n + g.n, 0);
	if (!groups.length && r.lastError) {
		errors += 1;
		if (!r.lastError.stack) lines.push(`  ${r.lastError.message}`);
	}
	if (r.lastError?.stack) lines.push(`  Last error's stack:`, ...r.lastError.stack.split('\n').map((l) => `    ${l.trim()}`));
	lines.push(...failed.map((url) => `  Failed to load: ${url}`));
	return { lines, errors };
}

/**
 * The error log as plain text, for the person to copy: every session this device still holds, the one running
 * now included, newest first, with each error it saw. A crash report (`formatCrashReport`) covers only a session
 * that ended badly; this covers a session that closed cleanly too, since most errors worth a report are caught,
 * logged and survived. It reads only this device's records and sends nothing: the person copies it and decides
 * where it goes. Error messages and stacks are already clipped when recorded (`noteError`); deck text is never
 * recorded (the module header).
 */
export function formatErrorLog(now: number): string {
	const records = sessionKeys()
		.map(readRecord)
		.filter((r): r is SessionRecord => r !== null)
		.sort((a, b) => b.startedAt - a.startedAt);
	const sessions = records.map(errorLogSession);
	const errors = sessions.reduce((n, x) => n + x.errors, 0);
	const ua = records.find((r) => r.ua)?.ua;
	const lines = [
		`Lattice Studio error log, copied ${new Date(now).toISOString()}`,
		'Kept on this device only. Read it before you share it.',
		`${records.length} session${records.length === 1 ? '' : 's'}, ${errors} error${errors === 1 ? '' : 's'}.`,
		...(ua ? [`Browser: ${ua}`] : []),
	];
	for (const x of sessions) lines.push('', ...x.lines);
	if (!records.length) lines.push('', 'No sessions recorded yet.');
	return lines.join('\n');
}

/**
 * Forget EVERY session record, the live one included — for Privacy & Data's
 * "Delete Everything", which promises to leave nothing behind.
 *
 * Distinct from `clearCrashReports` on purpose: that one spares the live record
 * because clearing your history should not blind the recorder mid-session. This
 * one does not, because a privacy sweep that skips the record currently holding
 * your deck's title would make the promise false. The recorder keeps running and
 * simply re-creates its record on the next beat, with a fresh trail.
 */
export function clearAllSessions(): void {
	// SEAL FIRST, delete second. Scrubbing the live record is not enough on its
	// own, and this was measured on the real Studio rather than reasoned about:
	// "Delete Everything" reloads the page ~1.1s later, and in that window the
	// shell's own React effects legitimately re-populate the record (the deck
	// state changes, so the `setCrashContext` effect re-runs) and `pagehide`
	// then persists it on the way out — putting a fully-populated record back
	// under a key that had just been deleted. Racing those effects is
	// unwinnable; refusing to write is not. Every write path is a no-op from
	// here until the next page load calls `startCrashSentinel`.
	sealed = true;
	for (const k of sessionKeys()) safeRemove(ls(), k);
	safeRemove(ss(), TAB_SESSION_KEY);
	// Tell every other Studio tab to seal itself and drop its live record. Written
	// then removed so a later wipe fires a fresh event (a `storage` event only
	// fires when the value CHANGES).
	const at = String(Date.now());
	safeSet(ls(), WIPE_SIGNAL_KEY, at);
	safeRemove(ls(), WIPE_SIGNAL_KEY);
	// …and leave the durable mark for tabs that were asleep for the event above.
	safeSet(ls(), WIPE_MARK_KEY, at);
	// The tab that DID the wipe has already sealed itself; record the mark so it
	// does not later "discover" its own wipe and re-run the scrub.
	seenWipeMark = at;
	if (live) {
		live.crumbs.length = 0;
		live.mem.length = 0;
		live.context = {};
		live.lastError = undefined;
		// `errorGroups` and `failedLoads` were missed by every earlier scrub, and the
		// console made that matter: these now hold text from the one channel this
		// module does not control, so a "Delete Everything" that left them on the
		// live record left exactly the content a wipe is for. (`catchUpOnWipe`
		// already cleared both; these two paths did not, one tab-depth apart.)
		live.errorGroups = undefined;
		live.failedLoads = undefined;
		live.errorCount = 0;
	}
}

/**
 * Bytes these records occupy right now — so the storage accounting that exists to
 * make accumulation VISIBLE can actually see them. A diagnostic that is invisible
 * to the storage diagnostic is how the next accumulation bug hides.
 */
export function crashReportStats(): { count: number; bytes: number } {
	let count = 0;
	let bytes = 0;
	for (const k of sessionKeys()) {
		const raw = safeGet(ls(), k);
		if (raw === null) continue;
		count++;
		bytes += k.length + raw.length;
	}
	return { count, bytes };
}

// ─────────────────────────────────────────────────────────────────────────────
// The recorder
// ─────────────────────────────────────────────────────────────────────────────

let live: SessionRecord | null = null;
let stop: (() => void) | null = null;
/**
 * Set by `clearAllSessions` — the user asked to be forgotten, so nothing more is
 * written for the rest of this page's life. Cleared only by a fresh
 * `startCrashSentinel`, i.e. the next load. See that function for why a scrub
 * alone was measurably not enough.
 */
let sealed = false;
/** Breadcrumbs dropped before `start()` ran (an early import racing the island). */
const preStart: Breadcrumb[] = [];
/**
 * The consent gate said no, so nothing may even be BUFFERED.
 *
 * `preStart` exists for a window of milliseconds — the gap between this module
 * being imported and `start()` running — and it drains into the record when the
 * recorder opens. With recording off that window becomes the whole session, and
 * the drain happens the moment someone flips the switch on: an hour of labels
 * gathered without consent, deck titles among them, written to disk right after
 * consent was given and all stamped `t: 0` as though they happened at once.
 * Measured, not theorized. So a declined start stops the buffering as well as
 * the recording, and empties what is already there.
 */
let declined = false;
/**
 * Have the once-per-document boot facts been read?
 *
 * They are READS of things that are only readable at start-up, and they now
 * happen ABOVE the consent gate (see `startCrashSentinel`) — so a later
 * enabling call must not re-read them, by which time this tab's own teardown has
 * cleared the mirror they came from.
 */
let bootLatched = false;

function newId(now: number): string {
	try {
		const uuid = globalThis.crypto?.randomUUID?.();
		if (uuid) return uuid.slice(0, 8) + now.toString(36);
	} catch {
		/* no crypto (very old browser / insecure context) */
	}
	return `${now.toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

type Mem = { usedJSHeapSize: number; jsHeapSizeLimit: number };
function readMemory(): Mem | null {
	try {
		const m = (globalThis.performance as unknown as { memory?: Mem })?.memory;
		if (!m || typeof m.usedJSHeapSize !== 'number' || !m.jsHeapSizeLimit) return null;
		return m;
	} catch {
		return null;
	}
}

function navigationType(): string {
	try {
		const e = performance.getEntriesByType?.('navigation')?.[0] as { type?: string } | undefined;
		return e?.type ?? '';
	} catch {
		return '';
	}
}

/**
 * Write the live record. On a quota failure, shed the trail (the part that grows)
 * and retry once — a recorder that dies of its own weight reports nothing at all.
 */
function persist(): void {
	if (!live || sealed) return;
	const key = SESSION_PREFIX + live.id;
	if (safeSet(ls(), key, JSON.stringify(live))) return;
	live.crumbs = live.crumbs.slice(-12);
	live.mem = live.mem.slice(-6);
	safeSet(ls(), key, JSON.stringify(live));
}

/** Record one labeled step. Callers pass LABELS — never deck text, never user prose. */
export function breadcrumb(kind: BreadcrumbKind, message: string): void {
	if (sealed || declined) return;
	const m = clip(message);
	if (!m) return;
	if (!live) {
		preStart.push({ t: 0, k: kind, m });
		if (preStart.length > MAX_CRUMBS) preStart.shift();
		return;
	}
	live.crumbs.push({ t: Date.now() - live.startedAt, k: kind, m });
	if (live.crumbs.length > MAX_CRUMBS) live.crumbs.shift();
}

/**
 * Attach or update the labels shown at the top of a report (deck title, posture,
 * slide count).
 *
 * The KEY COUNT is capped, not just the value length. Values were clipped from
 * the start, but nothing stopped a caller from writing an unbounded set of
 * distinct keys (`slide-1`, `slide-2`, …) — the one path in this module that
 * could have grown without limit, which is exactly the failure this recorder
 * must not have. Once full, existing keys still update; new ones are dropped.
 */
export function setCrashContext(patch: Record<string, string | number | undefined>): void {
	if (!live || sealed) return;
	for (const [k, v] of Object.entries(patch)) {
		if (v === undefined || v === null || v === '') delete live.context[k];
		else if (k in live.context || Object.keys(live.context).length < MAX_CONTEXT_KEYS) live.context[clip(k, 40)] = clip(String(v), 80);
	}
}

/**
 * Record an error the page DID survive. Non-fatal today, but it is the trail that
 * makes the next report legible — and the ErrorBoundary feeds this too, so a
 * caught React fault is in the record even though it never reached `window`.
 */
export function noteError(err: unknown, source?: string, where?: { file?: string; line?: number }): void {
	if (!live || sealed) return;
	const e = err as { message?: string; stack?: string } | undefined;
	const message = clip(e?.message || String(err ?? 'unknown error'), 300);
	const stack = e?.stack ? clip(e.stack, 1200) : undefined;
	const file = where?.file ? clip(where.file, 200) : undefined;
	const line = Number.isFinite(where?.line) ? where?.line : undefined;
	const opaque = isOpaqueError(message, file, stack);
	const t = Date.now() - live.startedAt;
	live.errorCount++;
	live.lastError = { message, stack, source, t, file, line, opaque: opaque || undefined };

	// FOLD BY MESSAGE. A stuck error fires on a timer and would otherwise fill the
	// 60-crumb ring with copies of itself, evicting the boot and nav crumbs that
	// give the trail its context — which is exactly what happened in the first
	// real report from a phone.
	const groups = (live.errorGroups ??= []);
	const hit = groups.find((g) => g.message === message);
	if (hit) {
		hit.n++;
		hit.lastT = t;
		return; // the group carries the repeat count; the trail keeps its narrative
	}
	// A DISTINCT message past the group cap gets NO breadcrumb either, and that
	// pairing is the whole point. Folding stopped a REPEATING error from filling
	// the 60-crumb ring — but `find` only looks among the first six groups, so
	// from the seventh distinct message on, nothing folded and every one took a
	// crumb. Harmless while the only source was `window.onerror`; with the console
	// as a source, 200 distinct messages evicted the boot, nav and lifecycle
	// crumbs and left a trail that was 60 lines of error and no context — the
	// exact failure the folding was written to prevent, one door over. `errorCount`
	// still counts them all, and `describeSession` says how many went unlisted.
	if (groups.length >= MAX_ERROR_GROUPS) return;
	groups.push({ message, n: 1, firstT: t, lastT: t, file, line, opaque: opaque || undefined, source });
	breadcrumb('error', source ? `${source}: ${message}` : message);
}

/** Longest any one `console.error` argument may contribute. `noteError` clips the whole message again. */
const ARG_MAX_CHARS = 400;

/** One `console.error` argument, as a short readable string. */
function describeValue(v: unknown): string {
	// CLIPPED HERE TOO, not only at `noteError`. A caller is free to log a
	// megabyte; without this the format pass builds two or three full-size copies
	// of it before anything trims, which is real work on the main thread for a
	// string that is about to become 300 characters.
	if (typeof v === 'string') return v.slice(0, ARG_MAX_CHARS);
	if (v === null) return 'null';
	if (v === undefined) return 'undefined';
	if (typeof v === 'object' || typeof v === 'function') {
		// EVERY PROPERTY READ IS INSIDE THE TRY. A getter that throws is the whole
		// reason this guard exists, and the first cut read `.message`/`.stack`
		// ABOVE it — so a `{ get message() { throw } }` argument escaped, and the
		// outer handler dropped the entire call, including the perfectly
		// recordable label logged beside it.
		try {
			if (v instanceof Error) return v.message ? `${v.name}: ${v.message}`.slice(0, ARG_MAX_CHARS) : String(v);
			// Duck-typed too: an Error thrown across a realm boundary — the preview
			// iframe, a worker — fails `instanceof`, and serializing it lands
			// `{"message":"…","stack":"…"}` in the report where the message belongs.
			const e = v as { message?: unknown; stack?: unknown; name?: unknown };
			// READ ONCE. These are the caller's properties and may be getters with
			// side effects — re-reading `message` for the test and again for the
			// value ran a logging getter twice, which is visible in devtools.
			const message = e.message;
			const name = e.name;
			if (typeof message === 'string' && typeof e.stack === 'string') {
				return (typeof name === 'string' && name ? `${name}: ${message}` : message).slice(0, ARG_MAX_CHARS);
			}
			// A circular structure or a BigInt makes `JSON.stringify` throw too.
			return JSON.stringify(v)?.slice(0, 200) ?? Object.prototype.toString.call(v);
		} catch {
			return '[unreadable value]';
		}
	}
	return String(v).slice(0, ARG_MAX_CHARS);
}

/** Does this string carry printf-style specifiers the console would substitute? */
const HAS_FORMAT_SPEC = /%[sdifoOjc%]/;
/** The same set, global, for the substitution pass. Two constants so no `lastIndex` is shared. */
const FORMAT_SPEC = /%[sdifoOjc%]/g;

/**
 * Fold `console.error(...)`'s arguments into one message, plus a stack when one
 * of them is a real `Error`.
 *
 * Exported for the unit suite, because this is the part with a wrong answer
 * available: React and a good many libraries log `console.error('%s failed', x)`,
 * and joining the raw arguments prints the format string VERBATIM with the
 * values tacked on the end — turning the one legible line in the report into a
 * puzzle. The specifiers are consumed the way a console consumes them.
 */
export function formatConsoleError(args: readonly unknown[]): { message: string; stack?: string } {
	const rest = args.slice();
	let head = '';
	if (typeof rest[0] === 'string' && HAS_FORMAT_SPEC.test(rest[0])) {
		const fmt = rest.shift() as string;
		head = fmt.replace(FORMAT_SPEC, (spec) => {
			if (spec === '%%') return '%';
			// `%c` takes a CSS string that styles the console output. It is consumed
			// so it cannot land in the report, where it is pure noise.
			if (spec === '%c') {
				rest.shift();
				return '';
			}
			return rest.length ? describeValue(rest.shift()) : spec;
		});
	}
	const message = [head, ...rest.map(describeValue)].filter(Boolean).join(' ').trim();
	// The STACK is the whole reason this path is worth having: it names the code.
	// Duck-typed as well as `instanceof`, because an Error thrown across a realm
	// boundary (the preview iframe, a worker) fails the instance check.
	// Guarded for the same reason `describeValue` is: this reads properties off an
	// object the caller controls, and a throwing getter here would lose the whole
	// call rather than just its stack.
	let stack: string | undefined;
	let fallbackMessage = '';
	try {
		const err = args.find(
			(a): a is Error => a instanceof Error || (!!a && typeof (a as Error).stack === 'string' && typeof (a as Error).message === 'string'),
		);
		stack = err?.stack;
		fallbackMessage = err?.message ?? '';
	} catch {
		/* an argument that will not be inspected — the message above still stands */
	}
	return { message: message || fallbackMessage || 'console.error (no arguments)', stack };
}

/**
 * A resource failed to LOAD — a script, stylesheet, image or font 404'd, was
 * blocked, or died mid-flight.
 *
 * These never reached the recorder before, because a failed load fires an event
 * that does not bubble and carries no message: `window.onerror` never sees it,
 * so the single most diagnosable Studio failure — a code-split chunk that
 * vanished when the site redeployed under an open tab — recorded nothing at all
 * while the page fell apart. The capture-phase listener that feeds this is the
 * only way to observe it, and unlike a sanitized `Script error.` it names the
 * exact URL.
 */
export function noteFailedLoad(url: string): void {
	if (!live || sealed) return;
	// STRIP THE QUERY, like `page` does. This string goes into a PUBLIC GitHub
	// issue body, and a resource URL is exactly the kind that carries a signed
	// token or a one-time key in its query. The module already refuses to record
	// `location.search` for this reason (see `startCrashSentinel`); a second field
	// that posts raw URLs would have quietly reopened the same hole. The path is
	// what identifies the file; the query never adds anything worth the risk.
	// `|| url` would have UNDONE this for a path-less URL: `<img src="?token=…">`
	// is legal HTML, its path part is empty, and the fallback restored the whole
	// string — query included — into a public issue body. An empty path is a fine
	// thing to record; the fallback is not.
	// An empty path is possible (`src="?token=…"`) and renders as a blank row, so
	// it is named rather than dropped — that a resource failed is the signal, and
	// the query it was carrying is exactly what must not be kept.
	const u = clip(url.split(/[?#]/)[0], 200) || '(unnamed resource)';
	const list = (live.failedLoads ??= []);
	if (list.includes(u)) return;
	if (list.length >= 8) list.shift();
	list.push(u);
	breadcrumb('error', `failed to load ${u}`);
}

/** Is the recorder running? (The Astro entry starts it; a second call is a no-op.) */
export function sentinelRunning(): boolean {
	return !!live;
}

/** The live record, for tests and the diagnostics readout. Never mutate it. */
export function liveSession(): Readonly<SessionRecord> | null {
	return live;
}

/**
 * Open a session and start recording. Idempotent — returns the existing stopper
 * if already running, so a double include (page script + island) is harmless.
 *
 * Call this as EARLY as possible: the interesting crashes happen deep in a long
 * session, but a boot-time one is only visible if the recorder was already up.
 */
export function startCrashSentinel(): () => void {
	if (stop) return stop;
	if (typeof document === 'undefined') return () => {};
	// ── ABOVE THE GATE: reads and deletes only. Neither records anything. ──
	//
	// THE BOOT FACTS ARE LATCHED FIRST, and getting this order wrong is not
	// academic — it shipped in the first cut of the consent gate and the checker
	// caught it. These three are readable at exactly one moment, and if the gate
	// returns before them they stay null for the life of the document. `isSameTab`
	// then answers false forever, and `isUncleanEnd`'s FIRST branch —
	// `closed && bfcached && sameTab`, the iOS eviction path — collapses to
	// `return false`. Effect: a report recorded on an iPhone while the switch was
	// on becomes permanently invisible the moment it is switched off, which is the
	// exact opposite of the promise the panel copy makes ("reports already saved
	// are still here"). Reading them costs nothing and writes nothing, so they
	// belong above the gate. (The tab mirror WRITE stays below it.)
	if (!bootLatched) {
		// Read the tab mirror BEFORE overwriting it — this is the tab-continuity
		// signal, and there is exactly one moment it is readable.
		priorTabSessionId = safeGet(ss(), TAB_SESSION_KEY);
		// The browser's OWN answer to "was this tab discarded?", available only on the
		// load that follows the discard (Chromium; absent elsewhere, which reads as
		// false and falls back to the `frozen` inference).
		priorTabDiscarded = document.wasDiscarded === true;
		bootNavType = navigationType();
		bootLatched = true;
	}
	try {
		seenWipeMark = ls()?.getItem(WIPE_MARK_KEY) ?? null;
	} catch {
		seenWipeMark = null;
	}
	const now = Date.now();
	// RETENTION IS NOT A RECORDING ACTIVITY — `pruneSessions` only ever DELETES.
	// Gating it was the second half of the same mistake: this is its only caller,
	// so with recording off nothing expired, and since every existing user upgrades
	// INTO off, their records would have sat there past the seven days this module
	// promises and past the cap that stops it becoming "the storage-accumulation
	// problem it exists to diagnose". It also sweeps unparseable records, which is
	// the one repair path for a corrupted store. Runs first, so a full store has
	// room for the new record when there is one.
	pruneSessions(now);

	// THE CONSENT GATE, and it sits here rather than at the call site on purpose.
	// Two callers start this module — the hoisted page script (CrashSentinel.astro)
	// and the Studio island — and a gate at either one is a gate the other can walk
	// around. Everything that RECORDS is below this line: the interval, the six
	// listeners, the console patch, the tab-mirror claim, and every write.
	if (!crashRecordingEnabled()) {
		declined = true;
		preStart.length = 0; // see `declined` — nothing gathered without consent is kept
		return () => {};
	}

	declined = false;
	sealed = false; // a new page load is a new session; the seal was for the old one

	const id = newId(now);
	liveId = id;
	live = newRecord(id, now, {
		// PATHNAME ONLY — never `location.search`. The report is built to be pasted
		// into a PUBLIC GitHub issue, and this module runs from a HOISTED page
		// script: it captures and persists before the island hydrates, which is
		// before `resumePendingAuth` scrubs the OpenRouter OAuth callback's
		// `?code=` off the URL. Verified end to end on the real Studio — the
		// authorization code reached the "Report on GitHub" href, and sat in
		// localStorage for up to seven days readable by any same-origin script.
		// docs/public/sw.js refuses to cache query-stringed navigations for exactly
		// this reason; this is the equivalent guard. A query string is recorded as
		// a bare PRESENCE flag, which keeps the one diagnostic bit ("this load had
		// params") without carrying a single one of their values.
		page: `${location.pathname}${location.search ? ' (with query params)' : ''}`,
		ua: navigator.userAgent,
		nav: bootNavType,
		// A tab can be opened straight into the background (a middle-click, a
		// restored window), so this is read rather than assumed to be false.
		hidden: document.visibilityState === 'hidden',
	});
	for (const c of preStart) live.crumbs.push(c);
	preStart.length = 0;
	safeSet(ss(), TAB_SESSION_KEY, id);

	const mem0 = readMemory();
	if (mem0) {
		live.mem.push({ t: 0, used: mem0.usedJSHeapSize, limit: mem0.jsHeapSizeLimit });
		live.memLimit = mem0.jsHeapSizeLimit;
		live.peakUsed = mem0.usedJSHeapSize;
	}
	breadcrumb('boot', `studio boot (${live.nav || 'navigate'})${priorTabDiscarded ? ', tab restored after a browser discard' : ''}`);
	// Pruned above the gate already, before this record existed — so there is no
	// `keepId` to pass and nothing to repeat here.
	persist();

	let ticks = 0;
	let beats = 0;
	let lastTick = now;
	let lastVisible = document.visibilityState === 'visible';

	const tick = () => {
		// Belt to the braces above. Whatever path this document woke by — including
		// one nobody has thought of yet — the heartbeat is the thing that would
		// resurrect deleted data, so it re-reads the mark before it can.
		if (catchUpOnWipe()) return;
		if (!live) return;
		const t = Date.now();
		const gap = t - lastTick;
		const visible = document.visibilityState === 'visible';
		// A late tick only means a STALL if the tab was visible across the whole
		// gap — a hidden tab is throttled by the browser on purpose, and calling
		// that a freeze would fill every report with noise.
		if (gap > STALL_MS && visible && lastVisible) {
			live.stallCount++;
			live.longestStallMs = Math.max(live.longestStallMs, gap);
			breadcrumb('stall', `main thread blocked ${(gap / 1000).toFixed(1)}s`);
		}
		lastTick = t;
		lastVisible = visible;
		// LATCHED ON THE HEARTBEAT TOO, not only on the events. The report says "the
		// tab was in the background when the recording stopped", and an event-only
		// latch cannot support that on any path where the document is torn down
		// without a `visibilitychange` first. The tick is the one thing that runs on
		// every path, so it is where the claim earns itself.
		live.hidden = !visible;
		ticks++;
		if (ticks % (BEAT_MS / TICK_MS) !== 0) return;

		beats++;
		live.lastBeat = t;
		const m = readMemory();
		if (m) {
			live.memLimit = m.jsHeapSizeLimit;
			live.peakUsed = Math.max(live.peakUsed ?? 0, m.usedJSHeapSize);
			const frac = m.usedJSHeapSize / m.jsHeapSizeLimit;
			const due = beats % MEM_EVERY_BEATS === 0;
			// Always keep the newest sample when pressure is high: the LAST reading
			// before the end is what the verdict turns on, and a 30s sampling gap
			// could leave the report showing a comfortable heap for a tab that died
			// of memory ten seconds later.
			if (due || frac >= MEM_PRESSURE) {
				live.mem.push({ t: t - live.startedAt, used: m.usedJSHeapSize, limit: m.jsHeapSizeLimit });
				if (live.mem.length > MAX_MEM_SAMPLES) {
					// Drop the SECOND sample, never the first: the opening reading is the
					// baseline the growth comparison needs.
					live.mem.splice(1, 1);
				}
			}
		}
		persist();
	};

	const timer = setInterval(tick, TICK_MS);

	const onError = (ev: ErrorEvent) => {
		noteError(ev.error ?? { message: ev.message }, ev.filename ? `${ev.filename}:${ev.lineno}` : 'window.onerror', {
			file: ev.filename || undefined,
			line: ev.lineno || undefined,
		});
		persist();
	};
	/**
	 * CAPTURE PHASE, and only for element targets.
	 *
	 * A resource that fails to load fires `error` AT THE ELEMENT and does not
	 * bubble, so the bubble-phase `onError` above never runs for it. Listening in
	 * the capture phase on `window` is the documented way to see them. Script
	 * exceptions also pass through here, but their `target` is `window` rather
	 * than an element — that test is what keeps the two paths from double-counting
	 * the same fault.
	 */
	const onCapturedError = (ev: Event) => {
		const el = ev.target as Element | null;
		if (!el || typeof (el as { tagName?: unknown }).tagName !== 'string') return;
		const url = el.getAttribute?.('src') || el.getAttribute?.('href');
		if (url) noteFailedLoad(url);
		persist();
	};
	const onRejection = (ev: PromiseRejectionEvent) => {
		noteError(ev.reason, 'unhandledrejection');
		persist();
	};
	/**
	 * THE CONSOLE, which was the biggest hole in what this recorder could see.
	 *
	 * `window.onerror` fires only for an exception NOBODY CAUGHT — and the most
	 * diagnostic failures in this app are caught: a `catch` that logs and degrades,
	 * React logging the error a boundary just absorbed, a library refusing bad
	 * input. Every one of them prints to the console, the console is wiped by the
	 * reload that follows a crash, and the report then said "no errors recorded"
	 * about a session that printed a stack trace seconds before it ended.
	 *
	 * There is no event for a console write, so this is a patch rather than a
	 * listener. Three properties keep a patch honest: the original is ALWAYS
	 * called (devtools shows exactly what it showed before), the capture is
	 * re-entrancy guarded (anything below that logs would otherwise recurse
	 * forever), and `stop()` restores it only if `console.error` is still ours —
	 * tearing a later patcher's function out from under it would be worse than
	 * leaving ours in place.
	 *
	 * `console.error` only. `warn` is where libraries put things that are working
	 * as intended, and a recorder that swallows those would bury the errors in
	 * them.
	 */
	const consoleObj = globalThis.console;
	const originalConsoleError = consoleObj?.error;
	let inConsoleCapture = false;
	/**
	 * `stop()` cannot always take the patch back out — if someone wrapped it in the
	 * meantime, restoring would tear THEIR function away — so it switches this
	 * instead, and an orphaned patch becomes a pure pass-through.
	 *
	 * Without it, a start → third-party wrap → stop → start sequence leaves the
	 * first patch alive INSIDE the third party's wrapper while the second patch
	 * sits on top: two live recorders, separate re-entrancy closures, so a single
	 * `console.error` was counted twice and the report printed "2x" for one
	 * occurrence — a false statement in a public issue.
	 */
	let disposedConsole = false;
	let lastConsolePersist = 0;
	const patchedConsoleError = (...args: unknown[]) => {
		if (!disposedConsole && !inConsoleCapture) {
			inConsoleCapture = true;
			try {
				// THE WIPE CHECK EVERY OTHER WRITE PATH PAYS. `tick`, `onResume` and
				// `onPageShow` all re-read the durable wipe mark before writing, on the
				// stated reasoning that the wake path nobody has thought of yet is the
				// one that resurrects deleted data. A console error IS such a path: a
				// tab that slept through another tab's "Delete Everything" hears no
				// event, and one library log would otherwise `persist()` the record —
				// deck title and all — back under the key the wipe had just removed.
				// NOT `return` — that would exit the whole function and skip the
				// pass-through below, i.e. a wipe would start SWALLOWING the console.
				// The only thing a wipe may stop is the recording.
				if (!catchUpOnWipe()) {
					const { message, stack } = formatConsoleError(args);
					noteError({ message, stack }, CONSOLE_SOURCE);
					const t = Date.now();
					if (t - lastConsolePersist > CONSOLE_PERSIST_MS) {
						lastConsolePersist = t;
						persist();
					}
				}
			} catch {
				/* a recorder must never break the console it borrowed */
			} finally {
				inConsoleCapture = false;
			}
		}
		return originalConsoleError?.apply(consoleObj, args as []);
	};
	if (consoleObj && typeof originalConsoleError === 'function') consoleObj.error = patchedConsoleError;

	const onCsp = (ev: SecurityPolicyViolationEvent) => {
		breadcrumb('error', `CSP blocked ${ev.violatedDirective}: ${ev.blockedURI}`);
		persist();
	};
	/**
	 * Latch whether anyone is looking. Cheap, and it is what lets a report tell an
	 * ordinary background unload from a session that died under someone's hands —
	 * see `SessionRecord.hidden`.
	 */
	const noteVisibility = () => {
		if (live) live.hidden = document.visibilityState === 'hidden';
	};
	const onVisibility = () => {
		if (!live) return;
		// A background tab coming to the front may have slept through a wipe in
		// another tab. Same reason as `onResume`: check before `persist` writes.
		if (catchUpOnWipe()) return;
		noteVisibility();
		breadcrumb('lifecycle', document.visibilityState);
		live.lastBeat = Date.now();
		persist();
	};
	// pagehide is the ONE reliable end-of-life event (beforeunload/unload do not
	// fire on mobile Safari). `persisted` means the page went into the bfcache and
	// may come back — close it anyway; `pageshow` reopens it if it does.
	const onPageHide = (ev: PageTransitionEvent) => {
		if (!live) return;
		noteVisibility();
		live.lastBeat = Date.now();
		live.closed = true;
		// `persisted` means the page went into the back/forward cache and MAY come
		// back — so it is closed, but not necessarily finished. Recording which kind
		// of ending it was is what closes the iOS blind spot: Safari fires pagehide
		// when the app is backgrounded, so a tab the OS later evicts leaves a record
		// that is `closed` AND `bfcached`, with no `pageshow` to clear it. Without
		// this flag that eviction is indistinguishable from a clean exit, and the
		// commonest "it reloaded itself" on an iPhone reported nothing at all.
		live.bfcached = !!ev?.persisted;
		breadcrumb('lifecycle', ev?.persisted ? 'pagehide (into the page cache)' : 'pagehide');
		persist();
	};
	// `pageshow` fires on EVERY load, not only a bfcache restore — measured on the
	// real Studio, where a plain first load logged "pageshow (restored)" as its
	// second breadcrumb. Only `persisted` means the page came back from the
	// bfcache; anything else is the ordinary load that already opened this record,
	// and re-stamping it would put a lie in every trail.
	const onPageShow = (ev: PageTransitionEvent) => {
		if (!live || !ev.persisted) return;
		// Back from the page cache, where this document was frozen and deaf to the
		// wipe broadcast. Same reason as `onResume`, different way of falling asleep.
		if (catchUpOnWipe()) return;
		live.closed = false;
		live.frozen = false;
		live.bfcached = false; // it DID come back — not an eviction after all
		noteVisibility();
		breadcrumb('lifecycle', 'pageshow (bfcache restore)');
		live.lastBeat = Date.now();
		persist();
	};
	// The Page Lifecycle API. `freeze` is the browser announcing this tab is now
	// discard-eligible — the record is left OPEN on purpose so that a tab which is
	// then discarded reports as a discard rather than vanishing silently.
	const onFreeze = () => {
		if (!live) return;
		// A frozen tab is by definition not the one in front of you, but the flag is
		// read rather than assumed — this module states what it observed.
		noteVisibility();
		live.frozen = true;
		live.lastBeat = Date.now();
		breadcrumb('lifecycle', 'freeze (tab discard-eligible)');
		persist();
	};
	const onResume = () => {
		if (!live) return;
		// The tab was suspended and could not hear a wipe broadcast. Check before
		// anything else — `breadcrumb`/`persist` below would write to storage.
		if (catchUpOnWipe()) return;
		live.frozen = false;
		noteVisibility();
		breadcrumb('lifecycle', 'resume');
		persist();
	};

	// A privacy wipe in ANOTHER tab has to reach this one. `sealed` is module
	// state, so tab A sealing itself did nothing for tab B — whose next beat
	// rewrote the record tab A had just erased, deck title and all, making
	// "Delete Everything" false whenever a second Studio tab was open. The
	// `storage` event fires in every OTHER document on the origin, which is
	// exactly the reach that was missing.
	const onStorage = (ev: StorageEvent) => {
		// CONSENT WITHDRAWN IN ANOTHER TAB. `stopCrashSentinel` is module state, so
		// tab A's switch did nothing for tab B — which kept recording, and whose next
		// beat wrote a record the user believed they had just turned off. This module
		// already reaches across tabs for a privacy wipe; consent is the same kind of
		// promise. Only the OFF direction is honored here: turning it on elsewhere
		// starts this tab on its next load, and the safe direction is the one worth
		// acting on immediately.
		if (ev.key === SETTINGS_KEY) {
			if (!crashRecordingEnabled()) stopCrashSentinel();
			return;
		}
		if (ev.key !== WIPE_SIGNAL_KEY || !ev.newValue) return;
		sealed = true;
		if (live) {
			live.crumbs.length = 0;
			live.mem.length = 0;
			live.context = {};
			live.lastError = undefined;
			live.errorGroups = undefined;
			live.failedLoads = undefined;
			live.errorCount = 0;
		}
		safeRemove(ls(), SESSION_PREFIX + (liveId ?? ''));
	};
	addEventListener('storage', onStorage);

	addEventListener('error', onError);
	addEventListener('error', onCapturedError, true);
	addEventListener('unhandledrejection', onRejection);
	document.addEventListener('securitypolicyviolation', onCsp);
	document.addEventListener('visibilitychange', onVisibility);
	addEventListener('pagehide', onPageHide as EventListener);
	addEventListener('pageshow', onPageShow as EventListener);
	document.addEventListener('freeze', onFreeze);
	document.addEventListener('resume', onResume);

	stop = () => {
		clearInterval(timer);
		// Inert first, THEN restore if it is still ours. The order matters: when a
		// third party has wrapped us the restore is skipped, and the flag is the only
		// thing that stops the orphan from going on recording.
		disposedConsole = true;
		if (consoleObj && consoleObj.error === patchedConsoleError && typeof originalConsoleError === 'function') consoleObj.error = originalConsoleError;
		removeEventListener('storage', onStorage);
		removeEventListener('error', onError);
		removeEventListener('error', onCapturedError, true);
		removeEventListener('unhandledrejection', onRejection);
		document.removeEventListener('securitypolicyviolation', onCsp);
		document.removeEventListener('visibilitychange', onVisibility);
		removeEventListener('pagehide', onPageHide as EventListener);
		removeEventListener('pageshow', onPageShow as EventListener);
		document.removeEventListener('freeze', onFreeze);
		document.removeEventListener('resume', onResume);
		if (live) {
			live.closed = true;
			live.lastBeat = Date.now();
			persist();
		}
		live = null;
		liveId = null;
		stop = null;
	};
	return stop;
}

/**
 * Stop recording and leave nothing behind from THIS session — the Workspace
 * switch going off.
 *
 * Distinct from the `stop()` returned by `startCrashSentinel`, which is an
 * ordinary teardown: that one stamps the record `closed` and PERSISTS it, because
 * a clean exit is a fact worth keeping. Turning the feature off is not an exit,
 * it is a withdrawal of consent, so the half-finished record of the session the
 * user was in the middle of must not be left on disk.
 *
 * Seals FIRST so the teardown's own final `persist()` is a no-op — the same
 * ordering `clearAllSessions` documents, and for the same reason: racing the
 * writes is unwinnable, refusing to write is not. PAST reports are deliberately
 * left alone; they are the user's data, and the Workspace group has an explicit
 * two-tap control for clearing them.
 */
export function stopCrashSentinel(): void {
	const id = liveId;
	sealed = true;
	if (stop) stop();
	if (id) safeRemove(ls(), SESSION_PREFIX + id);
	// The tab mirror is this session's claim on a record that no longer exists.
	safeRemove(ss(), TAB_SESSION_KEY);
}

/** Test-only reset — drops module state without touching storage. */
export function __resetSentinelForTest(): void {
	if (stop) stop();
	live = null;
	liveId = null;
	stop = null;
	priorTabSessionId = null;
	priorTabDiscarded = false;
	sealed = false;
	declined = false;
	bootLatched = false;
	seenWipeMark = null;
	preStart.length = 0;
	// Module-level and therefore NOT reset by clearing storage: a session proven
	// dead in one test stayed proven in the next, so a later test could pass or
	// fail for reasons that had nothing to do with the code under test.
	bootNavType = '';
}
