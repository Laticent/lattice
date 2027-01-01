// notify — the Studio's message kernel.
//
// Everything that tells the reader "this happened" through a floating pill comes
// through here, and the KIND it is raised as carries the policy. That is the whole
// point of the module: before it, every caller handed the system a bare string, so
// nothing could tell a disposable confirmation from an affordance the reader was
// reaching for, and policy had nowhere to live except each call site's judgment. It
// showed: a bundle import raised one pill per refused item, and a status message
// could evict an Undo.
//
// ── The three kinds, and what each declares ──────────────────────────────────
//
//   status   disposable text. ONE pill, rewritten in place — a second status
//            message replaces the first rather than stacking beside it. Never
//            carries an action.
//   action   text plus one affordance (Undo, Reload). Its OWN slot, so unrelated
//            status text can never replace a button mid-reach. One at a time: a
//            second action retires the first, which is not a cap for tidiness —
//            the superseded one is usually a DEAD button already (the Studio's
//            Undo guards its click on a source snapshot the next write falsifies).
//   sticky   an affordance that must outlive everything around it — today only
//            "this page is out of date, reload". Never expires, never evicted.
//
// At most one of each is on screen, which is what makes the Toaster's
// `visibleToasts={3}` a structural ceiling rather than a number someone liked. It
// is NOT three arbitrary toasts: it is three different kinds, and the common case
// is one.
//
// ── The copy ──────────────────────────────────────────────────────────────────
//
// One sentence of 60 characters or fewer that says what happened ("PDF ready."). Costs, counts, paths and how-to
// belong in the panel the action came from, or behind a "Details" action (engineering/house-style.md, Studio
// notice). `checkNoticeCopy` in tools/check-ownership.js fails a literal over the limit in a raiser's first
// argument; text in a variable, a constant or a `${…}` part is out of its reach, so keep that short by hand.
//
// ── What deliberately does NOT come through here ─────────────────────────────
//
// This kernel owns messages that are EVENTS, broadcast to whoever is looking. Two
// neighboring families are not events and are not absorbed:
//
//   · A CONDITION has no dwell. A panel strip that must be visible exactly while
//     Save is disabled cannot expire or be dismissed without lying — so it renders
//     where the control is, and takes only `announce.tsx` for its a11y half.
//   · An ADDRESSED notice is keyed to an entity and replayed when the reader comes
//     back to it. MastroChat's per-deck failure notice is consumed by the next
//     turn on that deck, never by time; a broadcast pill cannot express it.
//
// And a surface with no `<Toaster>` mounted on its route — the landing page, the
// docs, the layout reference, and any ErrorBoundary catching the tree that OWNS
// the Toaster — cannot be reached from here at all. Those render their own message.
// `engineering/decisions/2026-09-13-one-status-pill.md` carries the full census.
//
// ── The id is the mechanism, and it has two traps ────────────────────────────
//
// 1. MERGE. Sonner merges an incoming toast into the live one of the same id. In the
//    installed sonner (2.0.8), `toast.info` / `toast.error` (and a bare `toast()`, via
//    `message`) all run `ToastState.create` (`dist/index.mjs:174-280`), which updates
//    the live toast in place, and the Toaster's subscriber merges again with
//    `{...toasts[i], ...toast}`. So any field a later call OMITS keeps the value the
//    previous message left behind: a description from two messages ago riding under
//    new text, or an error's mark on the plain message after it. Every raiser here
//    therefore passes the full field set on every call, `undefined` included, and the
//    type through its typed raiser. That is what clears.
//
// 2. THE EXIT WINDOW. Auto-close does not remove a toast; it starts a 200ms exit
//    animation and schedules `removeToast` for the end of it (`TIME_BEFORE_UNMOUNT`,
//    `dist/index.mjs:425,574`), and that pending removal matches BY ID VALUE. A
//    message raised on the same id inside that window renders and is then deleted by
//    the PREVIOUS message's timer — it flashes and vanishes, ~2.6-2.8s after the
//    message before it, which is an ordinary working pace. Measured in jsdom against
//    the real Sonner. So a shared id is reused only while its pill is LIVE, and
//    rotates once it has closed. Liveness comes from Sonner's own `onAutoClose` /
//    `onDismiss` rather than a clock of ours, so a hover that pauses the dwell keeps
//    the pill live and keeps the rewrite in place.
//
// 3. THE RAISE THAT LANDS ON A DYING PILL — the other edge of the same window: a rewrite
//    raised just BEFORE the dwell ends, whose deferred publish arrives after the close.
//    `raiseSlot` carries the mechanism and the fix (close judged by id, the rewrite raised
//    again on a fresh one).
//
// 4. THE TIME NOBODY SAW. Sonner starts a pill's timer when it is added, but the pill starts transparent and fades in.
//    On a page that keeps freezing (a slow first visit), the fade never starts while the timer runs on, so the pill left
//    unseen (#4757: 4 of 240 deletes under load, each with frames drawn). So a timed notice goes up with no end, and
//    `onceShown` gives it its time on the first frame where it stands at full opacity. A rewrite of a pill already up
//    gets its time a frame later. What waits for the notice's end (a delete's purge) goes through `onLapse`, on the same clock.
//
// Raising twice in ONE tick is a fifth thing, and it is not a bug to fix here: it is
// what sharing a pill MEANS. The second message destroys the first. Compose one
// message instead — the Library's import funnel learned this by telling a reader a
// corrupt file was empty.
import { toast } from 'sonner';

// ── Record mode: what tests see instead of a pill ───────────────────────────
//
// A test suite turns toasts OFF at its highest level and reads what would have been said from a log. A toast is
// ambient: it floats over whatever the reader is doing, so in a test it lands over whatever the NEXT step clicks, and
// every spec that met one learned to dismiss it, wait it out or move it (the owner, 2026-12-07: "as a master tester i
// would turn off notifications toast … during tests. the only test that dont disable them are tests that need to
// validate the toast comes up"). So while the log exists, every raise appends one entry to it and draws NOTHING.
//
//   · The switch is the log itself, `globalThis.__feybonNotices` (an array). vitest.setup.ts installs a fresh one
//     before every unit test. The e2e suite cannot reach `globalThis` before boot from one place, so it seeds
//     `localStorage['feybon-notices'] = 'record'` in the config's storage pin, and the first read below turns that
//     into the log. Production sets neither, and nothing below runs for it.
//   · An entry keeps its button labels (a sticky's close X is "Close"), and `press(label)` presses one, so a test still drives Undo. One entry per
//     kind is OPEN at a time, as one pill per kind is on screen: a raise closes the open entry of its kind, a dismiss
//     closes the one it names, and a press closes its own. The test helpers refuse to press a closed entry, as a gone
//     pill has no button. There is no dwell: time never closes an entry, so a test never races one. The cost: what
//     waits on a live action (`actionLive`, which holds Follow's prompts while an Undo is up) waits until the test
//     presses, replaces or dismisses it, where a person would see it expire after `ACTION_DURATION`.
//   · The test helpers, not this file, carry the error messages: this file ships, and every byte here is eager JS.
//   · A suite about the toast itself opts back in (src/test/notices.ts `renderNotices()`, e2e/notices.ts
//     `RENDER_NOTICES`).

/** One notice as record mode keeps it. Plain data, so `page.evaluate` can return it whole. */
export type NoticeRecord = {
	id: string;
	kind: keyof typeof NOTICE_ID_PREFIX;
	message: string;
	description?: string;
	/** The button labels the pill would carry ("Undo"), and "Close" for a sticky's close X. */
	actions: string[];
	/** `Date.now()` at the raise. */
	time: number;
	/** False once a later raise of its kind replaced it, it was dismissed, or its action was pressed. */
	open: boolean;
	/** Presses the named button, as a click on it would. Not enumerable, so the entry stays plain data. */
	press?: (label: string) => void;
};

/** The storage value that turns record mode on for a page (the e2e suite's switch). */
export const NOTICES_STORAGE_KEY = 'feybon-notices';

type NoticeGlobal = { __feybonNotices?: NoticeRecord[] };
const G = globalThis as NoticeGlobal;

/** The record-mode log, or undefined when notices render. Created from the storage switch on first read. */
function noticeLog(): NoticeRecord[] | undefined {
	try {
		if (!G.__feybonNotices && localStorage.getItem(NOTICES_STORAGE_KEY) === 'record') G.__feybonNotices = [];
	} catch {
		// no storage (a node test, a locked-down browser): only an installed log turns record mode on
	}
	return G.__feybonNotices;
}
/**
 * True while notices are logged rather than drawn (every unit test, every e2e spec but a toast spec). An ambient
 * first-run cue (Present's gesture tip) obeys the same switch as a toast: it floats over the slide the same way, so a
 * test never meets it unless its file opted back in (`renderNotices()`, `RENDER_NOTICES`). One switch, not two (#15).
 */
export function noticesRecorded(): boolean {
	return !!noticeLog();
}
// Create the log at load when the storage switch is set, so a spec that clears storage later keeps it for the page.
noticeLog();

/** Close every entry under `id`: a rewrite reuses a live id, so one id can name several entries. */
function closeRecord(id: NoticeHandle): void {
	for (const n of G.__feybonNotices ?? []) if (n.id === id) n.open = false;
}

/** Base of each kind's toast id. A `#n` suffix advances when that kind's pill has
 *  closed — see trap 2 in the header. Exported for tests. */
export const NOTICE_ID_PREFIX = { status: 'lx-status', action: 'lx-action', sticky: 'lx-sticky' } as const;

/** A transient confirmation's dwell. */
export const STATUS_DURATION = 2600;

/** An affordance's dwell — long enough to read the message, find the button and
 *  reach it. Deliberately the LONGER of the two values this replaced (the Studio's
 *  Undo ran 5000ms, the Playground's draft-backup 6000ms, with no recorded reason
 *  for the difference): a missed Undo is a lost edit, a second of extra pill is not. */
export const ACTION_DURATION = 6000;

export type NotifyOptions = {
	/** Secondary lines, for an outcome one line cannot carry honestly. Shown under the
	 *  message, with its newlines kept. */
	description?: string;
	/**
	 * Override the dwell. Rare — a longer read needs longer on screen.
	 *
	 * The kernel owns each KIND's default (`STATUS_DURATION`, `ACTION_DURATION`). A
	 * shared override for a kind of CONTENT lives with the call sites that share it:
	 * `studio/toast-duration.ts`'s `DEGRADED_TOAST_MS` is the one today, and its own
	 * docblock carries the reasoning — a degradation names a file the author has to go
	 * and fix, and is the only surviving record that the export shipped something
	 * lesser, so it outlasts a confirmation by design. That division is deliberate: a
	 * default belongs to the kind, an override belongs to the thing being said.
	 */
	duration?: number;
	/**
	 * What kind of news this is. `error` says something failed or was refused: the toast shows the error mark instead
	 * of the info mark. Unset, an ordinary event.
	 */
	tone?: 'error';
};

export type ActionOptions = NotifyOptions & {
	/** The button's label — "Undo", "Reload". One word or two. */
	label: string;
	onClick: () => void;
	/**
	 * What the button could still have stopped: a delete's purge. Runs once, `LAPSE_GRACE` after the notice's time ends
	 * (so an Undo tapped as it leaves still counts), and never once the button was pressed. It waits while the pill is
	 * still up (a pointer resting on it holds it open). A notice replaced before it showed starts its time then.
	 */
	onLapse?: () => void;
};

/** How long after its time an action notice's `onLapse` runs. */
export const LAPSE_GRACE = 1000;

/** A sticky's button is optional: its close X is always there (it never leaves on its own), so it carries a button
 *  only when the button DOES something ("Reload"), never a no-op "OK" beside the X (owner, 2026-12-07). */
export type StickyOptions = NotifyOptions & { label?: string; onClick?: () => void };

/** What `notifyAction` / `notifySticky` hand back, for a caller that needs to retire
 *  its own notice early (the Studio's Undo withdraws when the source moves under it). */
export type NoticeHandle = string | number;

type Wire = (closed: () => void) => { action?: { label: string; onClick: (e?: unknown) => void }; onLapse?: () => void };
/** `last` is the newest raise's arguments, kept so a raise that landed on a dying pill can be
 *  raised again on a fresh id (trap 3 in `raiseSlot`). */
type Slot = { id: string; live: boolean; seq: number; raise: number; clicked?: number; last?: { message: string; fields: Record<string, unknown>; wire?: Wire } };
/** A dying id → the id its message was raised again on (trap 3), so an old handle still dismisses it. */
const moved = new Map<NoticeHandle, NoticeHandle>();
const current = (h: NoticeHandle): NoticeHandle => {
	let id = h;
	for (let n = 0; moved.has(id) && n < 64; n++) id = moved.get(id) as NoticeHandle;
	return id;
};
/** Dismissing the slot's own pill ends its life NOW: Sonner applies a dismiss two animation frames late,
 *  so a raise in the same tick would otherwise reuse the id and be deleted with it. */
function retire(id: NoticeHandle): void {
	for (const slot of Object.values(slots)) if (slot.id === id) slot.live = false;
	if (noticeLog()) closeRecord(id);
	else toast.dismiss(id);
}
const slots: Record<keyof typeof NOTICE_ID_PREFIX, Slot> = {
	status: { id: '', live: false, seq: 0, raise: 0 },
	action: { id: '', live: false, seq: 0, raise: 0 },
	sticky: { id: '', live: false, seq: 0, raise: 0 },
};

/**
 * Call `then` on the first frame where the pill `id` stands at full opacity (trap 4), or once `waiting()` is false: it
 * was closed or replaced. With no Toaster on the page there is no pill to wait for, so 60 frames without one end the
 * wait too, and `then` hears `false`. Frames, not milliseconds: a frozen page draws none, and none are counted against it.
 *
 * It also waits while Sonner holds the pill for a pointer, because raising it again makes Sonner forget the hold
 * (`toasts.length <= 1` sets `expanded` false) and its time would run out under that pointer. This keeps Sonner's own
 * books: a pointer that enters the toasts or moves on them starts the hold, and a removal that leaves one pill ends it.
 * Two easier readings are wrong, and each left the next notice up: `:hover` alone, which WebKit keeps after a tap, and
 * any `mouseover`, which WebKit sends from one part of the toasts to another when a pill goes under a still mouse.
 */
function onceShown(id: string, waiting: () => boolean, then: (drawn: boolean) => void): void {
	let missing = 0;
	let held = false;
	let pills = 0;
	const inside = (at: EventTarget | null) => !!(at as Element | null)?.closest?.('[data-sonner-toaster]');
	const over = (event: Event) => {
		const e = event as MouseEvent;
		held ||= inside(e.target) && (e.type === 'mousemove' || !inside(e.relatedTarget));
	};
	const listen = (add: boolean) => {
		for (const type of ['mouseover', 'mousemove']) document[add ? 'addEventListener' : 'removeEventListener'](type, over, true);
	};
	const look = () => {
		const pill = document.querySelector(`[data-testid="${id}"]`);
		const list = pill?.parentElement;
		if (list && list.childElementCount !== pills) {
			// The first look only counts: the pointer's event can come before it.
			if (pills && list.childElementCount < 2) held = false;
			pills = list.childElementCount;
		}
		const shown = pill ? Number(getComputedStyle(pill).opacity || 1) > 0.99 && !(held && list?.matches(':hover')) : ++missing > 60;
		if (!shown && waiting()) return void requestAnimationFrame(look);
		listen(false);
		then(!!pill);
	};
	listen(true);
	requestAnimationFrame(look);
}

/** Run `onLapse` once `ms` and the grace have passed and the pill is no longer up. */
function lapseAfter(ms: number, up: () => boolean, onLapse: () => void): void {
	const due = () => {
		if (up()) setTimeout(due, LAPSE_GRACE);
		else onLapse();
	};
	setTimeout(due, ms + LAPSE_GRACE);
}

/**
 * Raise one kind's pill, replacing whatever that kind was showing.
 *
 * Rewriting a LIVE pill reuses its id, so Sonner updates in place and re-arms the
 * dwell from full. Once the pill has closed the id rotates, because a pending
 * removal still names the old one for 200ms (trap 2).
 */
function raiseSlot(
	kind: keyof typeof NOTICE_ID_PREFIX,
	message: string,
	fields: Record<string, unknown>,
	/** Handed the slot's own "this pill is gone" callback, for a kind that has a close
	 *  path Sonner does not report (see `notifyAction`). */
	wire?: Wire,
	/** Internal: a re-raise after trap 3 keeps the raise number it is standing in for. */
	again?: number,
): NoticeHandle {
	const slot = slots[kind];
	const log = noticeLog();
	if (log) return recordSlot(log, kind, message, fields, wire);
	if (!slot.live) slot.id = `${NOTICE_ID_PREFIX[kind]}#${++slot.seq}`;
	slot.live = true;
	const id = slot.id;
	const token = again ?? ++slot.raise;
	slot.last = { message, fields, wire };
	// 3. THE RAISE THAT LANDS ON A DYING PILL. Sonner publishes a toast a macrotask late
	//    (`setTimeout` + `flushSync` in the Toaster's subscriber, `dist/index.mjs:966`), so a
	//    rewrite raised just before the live pill's dwell ends reuses its id, and the pill's
	//    own close timer can fire BEFORE the rewrite lands. The pill then dies with the new
	//    text merged into it (`data-removed`), and the rewrite never shows. studio-smoke hit
	//    it (ci-flake-audit §3): "Generated .pricing-trio" raised 2.6 s after "Saved
	//    .quarter-callout", and the "Saved .pricing-trio" after it vanished too.
	//
	//    So a close is judged by ID, not by which raise registered the callback. Any close
	//    callback that fires means the pill with that id is going: Sonner re-runs its timer
	//    and reads the merged `onDismiss` / action whenever a rewrite lands, so a superseded
	//    raise's callback can only fire in the gap before the rewrite reached the pill, and
	//    that pill is already being deleted. The slot then stops being live, and if a newer
	//    raise went to that dying id, its message is raised again on a fresh one, keeping its
	//    raise number so `actionLive` still recognizes it. A callback for an id the slot has
	//    already moved past does nothing.
	const closed = () => {
		if (slot.id !== id || !slot.live) return;
		slot.live = false;
		if (slot.raise !== token && slot.last) {
			const fresh = raiseSlot(kind, slot.last.message, slot.last.fields, slot.last.wire, slot.raise);
			// A caller holding the dying id (the Undo pill, download.js's Save) still retires the pill it raised.
			moved.set(id, fresh);
		}
	};
	// After a re-raise the dying pill and the fresh one both carry this raise's button for 200 ms, so a
	// caller's action runs at most once per raise, whichever of the two is clicked.
	const { action, onLapse } = wire?.(closed) ?? {};
	if (action) {
		const run = action.onClick;
		action.onClick = (e?: unknown) => {
			if (slot.clicked === token) return;
			slot.clicked = token;
			run(e);
		};
	}
	// `fields` FIRST: the liveness callbacks are the slot's own bookkeeping and a
	// caller's options must never be able to land on top of them. Spread the other way
	// round, one future `onAutoClose` in an options object silently stops the slot
	// tracking its own pill — which is finding #1 below, re-introduced for all three
	// kinds by a one-line edit nothing would catch.
	// The type picks Sonner's icon, and only its typed raisers set it: a bare `toast()` resets the type to undefined.
	const draw = (duration: number) =>
		(fields.type === 'error' ? toast.error : toast.info)(message, { ...fields, action, duration, id, testId: id, onAutoClose: closed, onDismiss: closed });
	const dwell = fields.duration as number;
	draw(Number.POSITIVE_INFINITY);
	if (dwell === Number.POSITIVE_INFINITY) return id;
	// Trap 4. `up` is judged by id too: a re-raise (trap 3) keeps the raise number, and its own wait takes over.
	const up = () => slot.live && slot.id === id && slot.raise === token;
	onceShown(id, up, (drawn) => {
		if (up()) draw(dwell);
		else if (slot.live && slot.raise === token) return;
		if (onLapse) lapseAfter(dwell, () => drawn && actionLive(token), onLapse);
	});
	return id;
}

/** Sonner's toast type for a notice: it picks the icon. */
const toastType = (opts: NotifyOptions) => (opts.tone === 'error' ? 'error' : 'info');

/**
 * Record mode's raise (see the header above `NoticeRecord`): one entry per raise, the kind's open entry closed. The slot is kept as a pill would keep it, so `actionRaise` / `actionLive` / `dismissActionNotice` answer the
 * same way, and a pressed action closes its entry the way a click closes its pill.
 */
function recordSlot(log: NoticeRecord[], kind: keyof typeof NOTICE_ID_PREFIX, message: string, fields: Record<string, unknown>, wire?: Wire): NoticeHandle {
	const slot = slots[kind];
	// The id rule a pill keeps: a rewrite of a live notice keeps its id (a caller holding the handle still names it),
	// and the id rotates once it has closed. The rewrite is a new entry; the one it replaced closes.
	if (slot.live) closeRecord(slot.id);
	else slot.id = `${NOTICE_ID_PREFIX[kind]}#${++slot.seq}`;
	slot.live = true;
	slot.raise++;
	const id = slot.id;
	const done = () => {
		closeRecord(id);
		if (slot.id === id) slot.live = false;
	};
	const { action, onLapse } = wire?.(done) ?? {};
	// No pill, so no fade to wait for and no dwell: its lapse is timed from the raise.
	if (onLapse) setTimeout(onLapse, (fields.duration as number) + LAPSE_GRACE);
	const actions = action ? [action.label] : [];
	// The close X is a button too (a sticky's), recorded as "Close".
	if (fields.closeButton) actions.push('Close');
	const entry: NoticeRecord = { id, kind, message, description: fields.description as string | undefined, actions, time: Date.now(), open: true };
	Object.defineProperty(entry, 'press', { value: (label: string) => (label === 'Close' ? done() : action?.onClick()) });
	log.push(entry);
	return id;
}

/**
 * Tell the reader something happened. The common case, and the disposable one —
 * a second call replaces this message rather than stacking beside it.
 */
export function notify(message: string, opts: NotifyOptions = {}): void {
	raiseSlot('status', message, {
		duration: opts.duration ?? STATUS_DURATION,
		// Passed every time, like the fields below (trap 1): a rewrite inherits an omitted type. Sonner draws the icon
		// for it (ui/sonner.tsx `icons`).
		type: toastType(opts),
		// Both passed unconditionally, `undefined` included — see trap 1. An omitted
		// key inherits the previous message's value, and for `action` that means a
		// button surviving onto a message with nothing to undo.
		description: opts.description,
		action: undefined,
		// No close X: a status line leaves on its own (a swipe still closes it; Esc does not). Passed every time (trap 1).
		closeButton: false,
	});
}

/**
 * Tell the reader something happened AND offer one way to respond to it.
 *
 * THE CLICK IS A CLOSE PATH SONNER DOES NOT REPORT. Its action button runs
 * `toast.action.onClick(...)` and then `deleteToast()` — with no `onDismiss`
 * (`dist/index.mjs:816-821`). The close button and the swipe both fire it; this one
 * does not. Left alone, a slot whose affordance was CLICKED stays `live` forever, so
 * its id never rotates and the exit-window protection above is simply off for it —
 * the next message on that kind renders and is then deleted by this one's pending
 * removal. So the caller's handler is wrapped to report the close itself.
 *
 * This path did not exist before the kernel: the pill that preceded it always passed
 * `action: undefined`, so nothing in the app had ever mounted an action button.
 */
export function notifyAction(message: string, opts: ActionOptions): NoticeHandle {
	const { onLapse } = opts;
	let pressed = false;
	return raiseSlot(
		'action',
		message,
		// No close X: an action notice leaves on its own, and its one button is the reason it is up.
		{ duration: opts.duration ?? ACTION_DURATION, description: opts.description, type: toastType(opts), closeButton: false },
		(closed) => ({
			onLapse: onLapse && (() => void (pressed || onLapse())),
			action: {
				label: opts.label,
				onClick: () => {
					pressed = true;
					opts.onClick();
					closed();
				},
			},
		}),
	);
}

/**
 * The same `notifyAction`, raised by an event instead of an import — for a module the app
 * loads lazily. Importing this file from a lazy chunk makes the bundler split `notify` into
 * a first-paint chunk of its own and reshuffle the shared chunks around it: measured on
 * download-ios.js, +1,239 B gz of first-paint JS on the Studio and +460 B on the Playground
 * (docs/route-budget.json). The listener calls `preventDefault()` to say it showed the
 * notice, so the sender can fall back when no page code is listening.
 */
export const NOTIFY_ACTION_EVENT = 'feybon:notify-action';
export const NOTIFY_DISMISS_EVENT = 'feybon:notify-dismiss';
if (typeof window !== 'undefined') {
	window.addEventListener(NOTIFY_ACTION_EVENT, (e) => {
		const d = (e as CustomEvent<{ message?: string; opts?: ActionOptions }>).detail;
		if (!d?.message || !d.opts) return;
		e.preventDefault();
		// No label: a plain status notice with its own dwell (fix-all's report), no button.
		if (!d.opts.label) notify(d.message, d.opts);
		else (d as { handle?: NoticeHandle }).handle = notifyAction(d.message, d.opts);
	});
	// Its pair: retire a notice raised that way, by the handle the listener wrote back.
	window.addEventListener(NOTIFY_DISMISS_EVENT, (e) => {
		const h = (e as CustomEvent<{ handle?: NoticeHandle }>).detail?.handle;
		if (h) dismissNotice(h);
	});
}

/**
 * A notice that must outlive everything around it, until the reader deals with it.
 * Today: the page is out of date because the site was rebuilt while this tab sat
 * open. Never expires — so use it only where waiting is the correct behavior.
 */
export function notifySticky(message: string, opts: StickyOptions): NoticeHandle {
	const { label, onClick } = opts;
	return raiseSlot(
		'sticky',
		message,
		// The close X: a sticky never leaves on its own, so the reader needs a way to put it away. Only here (the
		// Toaster sets no `closeButton`): on a notice that leaves by itself the X is clutter.
		{ duration: Number.POSITIVE_INFINITY, description: opts.description, type: toastType(opts), closeButton: true },
		// Same unreported close path as `notifyAction` — see its docblock. No button without a label: `action:
		// undefined` is passed, not omitted (trap 1), so a rewrite never inherits the last one's button.
		(closed) => ({
			action:
				label && onClick
					? {
							label,
							onClick: () => {
								onClick();
								closed();
							},
						}
					: undefined,
		}),
	);
}

/**
 * Which raise of the action kind is on screen now. Read it right after `notifyAction`
 * and keep it with the handle; `dismissActionNotice` compares against it.
 */
export function actionRaise(): number {
	return slots.action.raise;
}

/** True while the action pill raised as `raise` is still on screen (not replaced, not closed). */
export function actionLive(raise: number): boolean {
	return slots.action.live && slots.action.raise === raise;
}

/**
 * Retire an ACTION notice only if it is still the one on screen. The action kind has one
 * slot and a rewrite reuses the live id, so after a later `notifyAction` the old handle
 * names that newer message; a bare `dismissNotice` would close it. Pass the handle
 * `notifyAction` returned and the `actionRaise()` read right after it. No-op once
 * something else was raised or the pill is gone.
 */
export function dismissActionNotice(handle: NoticeHandle, raise: number): void {
	// The slot's CURRENT id, not the handle: after trap 3 the same raise may be standing on a
	// fresh id. `actionLive(raise)` is what proves the current id is still this raise's.
	if (actionLive(raise)) retire(slots.action.id || current(handle));
}

/** True while a sticky notice is on screen: the next one would take its place, and its button with it. */
export function stickyLive(): boolean {
	return slots.sticky.live;
}

/**
 * A function that closes the STICKY notice on screen now, and nothing raised after it: the kind has one slot and a
 * rewrite reuses the live id, so a bare `dismissNotice` would close the newer message. Call it right after `notifySticky`.
 */
export function stickyCloser(): () => void {
	const { raise } = slots.sticky;
	return () => {
		if (slots.sticky.live && slots.sticky.raise === raise) retire(slots.sticky.id);
	};
}

/** Retire a notice early. Safe to call on one already gone. */
export function dismissNotice(handle: NoticeHandle): void {
	retire(current(handle));
}

/**
 * Test-only: forget which pills are live. The module keeps process-wide state, so a
 * suite asserting id rotation has to start from a known point.
 *
 * `seq` is deliberately NOT rewound. Sonner's own store is module-global too and
 * outlives a React unmount, so a rewound counter hands the next test an id a LINGERING
 * toast still answers to — which merges the two, and the suite reads one pill where it
 * raised two (or two where it raised one, depending on order). Monotonic ids cost
 * nothing and make each test's pills its own.
 */
export function __resetNotify(): void {
	for (const slot of Object.values(slots)) Object.assign(slot, { id: '', live: false, raise: 0, clicked: undefined, last: undefined });
	moved.clear();
}
