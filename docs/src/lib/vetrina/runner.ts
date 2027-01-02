// Vetrina — the RUNNER: the whole engine. It mounts the stage, installs the
// capture-phase take-over guard, plays a Walkthrough, and routes every terminal path
// (complete / take-over / exit / unmount / error) through one idempotent `stop()`.
//
// WHAT A STRAY PRESS DOES is `takeover.onStray`. By default it pauses the run (./guard keeps it from the app, ./clock
// stops the time); only `'end'` is the original "first touch takes over", and everything I2 says below is about it.
//
// The runner — NOT the consumer — enforces the invariants (I1-I9), so every authoring
// layer (the raw Walkthrough, storyboard(), scene()) is equally safe:
//   - I2  take-over: the first real off-stage input aborts + falls through.
//   - I6  idempotent teardown; abort is terminal for narration, not just actuation.
//   - I8  after abort, the actions bag is inert (an abort-guarded proxy).
//   - I9  run-scoped typing baseline on ctx; intro is a runner responsibility.
// There is NO step interpreter here - storyboard()/scene() are library functions that
// return a Walkthrough.

import { bindClock, createClock } from './clock.js';
import { type GuardHost, installGuard, type StrayVia, type Verdict } from './guard.js';
import { type Narrator, pausable, SILENT_NARRATOR } from './narrate.js';
import { type Pacing, resolvePacing } from './pacing.js';
import type { TourRecorder } from './recorder.js';
import { createStage, isAbortError, type Stage, type Target, wait } from './stage.js';
import { resolveTheme, type Theme } from './theme.js';

/** How typed text LANDS in the host (native editor inserts). Omit if a host never types. */
export interface TypeOps {
	set(text: string): void;
	append(text: string): void;
	/** Optional live read of the current document - lets a composed segment diff against
	 *  the real text rather than a tracked baseline. Falls back to the run-scoped tracker. */
	read?(): string;
}
/** Per-`type` options (distinct from `TypeOps`). */
export interface TypeOpts {
	cadence?: number;
	/** Set the whole text at once with NO keystroke animation (the instant-beat path). */
	instant?: boolean;
}

export type StopReason = 'complete' | 'takeover' | 'exit' | 'error';

/** Cooperative hand-off: suspend take-over for THIS beat, wait for the user's real action. */
export interface AwaitUserOpts {
	/** The expected gesture (e.g. a click on #next). Any other input is a stray press (`takeover.onStray`). */
	match: (e: Event) => boolean;
	/** Without a timeout a wrong-input user can hang - supply one. A wrong press starts it again, twice at most. */
	timeout?: number;
	/** When the time starts: a promise for the cursor's arrival. Default: now. */
	from?: Promise<unknown>;
	/** What the turn points at. With `hint`, a wrong press circles it and says the hint instead of pausing. */
	target?: Target;
	/** A few words for a wrong press: "Not that one. Press Share, where I'm pointing." */
	hint?: string;
	/** Input that reaches the app without finishing the turn (arrow keys inside the open menu). */
	allow?: (e: Event) => boolean;
	/** Is the thing to press still there? False for a second and a half resolves the turn with `vetrina:gone`. */
	alive?: () => boolean;
	/** Once matched, leave the app with the user (they started typing) until the next `handOver` ends, or the run. */
	keep?: boolean;
	/** What a timeout does (default 'abort'). */
	onTimeout?: 'abort' | 'resume';
}

/** The context a Walkthrough drives. `A` is the host's action bag - the engine names nothing in it. */
export interface RunContext<A> {
	stage: Stage;
	/** Abort-guarded proxy of the host actions: every call is a no-op once the run aborts (I8). */
	actions: A;
	signal: AbortSignal;
	/** Type toward a target at a human cadence. Requires `TypeOps` on the run (throws otherwise). */
	type(target: Target, text: string, opts?: TypeOpts): Promise<void>;
	/** Cooperative hand-off. Resolves with the user's real event, or per `onTimeout`. */
	awaitUser(opts: AwaitUserOpts): Promise<Event>;
	/** While `body` runs, the app is the user's: their input reaches it and is not a stray press. */
	handOver<T>(body: () => Promise<T>): Promise<T>;
	/** The run's narrator — the host's, or `SILENT_NARRATOR` when none was wired. Always
	 *  present, so a beat has one code path: ask, and take the estimate when the answer is
	 *  "I have no opinion". */
	narrator: Narrator;
	/** The run's duration model (./pacing) — where a beat's reading dwell and settle come from
	 *  when the narrator supplies no measurement. */
	pacing: Pacing;
	/** OPTIONAL: the recorder writing this run down as a seekable FTT (./recorder). */
	recorder?: TourRecorder;
}

export type Walkthrough<A> = (ctx: RunContext<A>) => Promise<void>;

export interface RunHandle {
	readonly active: boolean;
	/** Host-initiated exit; routes through the same teardown as every other terminal path. */
	stop(): void;
	readonly paused: boolean;
	/** Pause the run. Without `hold` it is the viewer's pause, and Play ends it. With `hold` it is the host's: the
	 *  caption gives the reason in `note`, there is no Play, and only `resume()` ends it. */
	pause(o?: { note?: string; hold?: boolean }): void;
	/** End the host's hold. A pause the viewer made stays until they press Play. */
	resume(): void;
}

export interface RunOptions<A> {
	/** The host app subtree the walkthrough drives (string Targets resolve within it). */
	root: HTMLElement;
	/** The host's own state setters (bound to real state). */
	actions: A;
	/** The walkthrough - usually `scene(...).build()` or `storyboard(seed, [...])`. */
	play: Walkthrough<A>;
	/** How text lands, if this host types. */
	type?: TypeOps;
	/** Theming — CSS-first --vt-* tokens, or this JS convenience (accent/speed/pointer/cues) (§9). */
	theme?: Theme;
	/** OPTIONAL narration. Give the run something that can time (and optionally speak) a line
	 *  and three things change: each `say` beat dwells for the line's REAL duration instead of a
	 *  reading estimate, a `Step.at` cue can land its action on the word that names it, and a
	 *  voiced narrator keeps the caption up during the action instead of stepping aside.
	 *
	 *  Vetrina defines the port and nothing else (./narrate); the Cadenza-backed implementation
	 *  lives outside the library, because these two are separately spin-off-able and the boundary
	 *  gate is what keeps them that way. */
	narrate?: Narrator;
	/** OPTIONAL: record this run as a seekable FTT (./recorder, FTT step 4). The storyboard feeds
	 *  it; the host reads `recorder.ftt(steps)` once the run ends. */
	record?: TourRecorder;
	/** Called AFTER teardown (I7) - the host restores whatever it wants. */
	onStop?: (reason: StopReason) => void;
	/** Play the opening flourish (materialize + wave) once at the start. Default true. */
	intro?: boolean;
	/** What a press, a key or any other input does when the run did not ask for it. */
	takeover?: {
		/** `'pause'` (default): the run stops where it is and shows Play. `'ignore'`: it carries on. Both keep the
		 *  input from the app, and end only on Escape, Stop, or the host. `'end'`: the first input ends the run and
		 *  reaches the app. The viewer is never trapped in any of them: see README, "Stray input". */
		onStray?: 'pause' | 'ignore' | 'end';
		/** `'end'` only: 'window' (default - a full-page demo) or 'root' (an embedded consumer). */
		scope?: 'root' | 'window';
		/** `'end'` only: don't abort a tutorial on a lone Shift/Ctrl/Alt/Meta or an IME composition key. */
		ignoreModifierKeys?: boolean;
	};
	/** Where the overlay mounts (default: the root's document body). */
	portalRoot?: HTMLElement;
	/** Stacking context for hosts that go higher than the default. */
	zIndex?: number;
}

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta']);
// One button, one meaning at a time: the first time Play asks for the voice again, the next time it goes on without.
const VOICE_LOST = ["The voice didn't load. Press Play to try again.", "The voice still won't load. Press Play to go on without it."];
const SUPPRESS_MS = 350; // swallow the tail of a resolving gesture after awaitUser

/** Module-level single-flight latch (I6d): only one walkthrough runs at a time. */
let activeRun: RunHandle | null = null;

/** Longest common prefix length - the diff pivot for typing (shared with the director). */
function commonPrefix(a: string, b: string): number {
	const n = Math.min(a.length, b.length);
	let i = 0;
	while (i < n && a[i] === b[i]) i++;
	return i;
}

function newAbort(): Error {
	const e = new Error('vetrina aborted');
	e.name = 'AbortError';
	return e;
}

/** Wrap the host actions so every method is a no-op once `signal` aborts (I8). Pure — unit-tested. */
export function guardedActions<A>(actions: A, signal: AbortSignal, around: <T>(fn: () => T) => T = (fn) => fn()): A {
	if (typeof actions !== 'object' || actions === null) return actions;
	return new Proxy(actions as object, {
		get(t, k, r) {
			const v = Reflect.get(t, k, r);
			if (typeof v === 'function') {
				return (...args: unknown[]) => (signal.aborted ? undefined : around(() => (v as (...a: unknown[]) => unknown).apply(t, args)));
			}
			return v;
		},
	}) as A;
}

export function run<A>(opts: RunOptions<A>): RunHandle {
	if (activeRun) {
		// Single-flight: a NAMED throw, never a silent inert handle. Compose with
		// `await segment(ctx)` inside a play - never a nested run().
		throw new Error('vetrina: a walkthrough is already running (single-flight); compose with segment(ctx), not a nested run()');
	}

	const { root, play } = opts;
	const controller = new AbortController();
	const signal = controller.signal;
	const scope: 'root' | 'window' = opts.takeover?.scope ?? 'window';
	const scopeNode: EventTarget = scope === 'root' ? root : window;

	const resolved = resolveTheme(opts.theme); // validates colors up front (throws on url()/invisible)

	const onStray = opts.takeover?.onStray ?? 'pause';
	const holds = onStray !== 'end';
	const clock = createClock();
	bindClock(signal, clock);
	const narrator = pausable(opts.narrate ?? SILENT_NARRATOR, clock, (heard) => (heard ? (lost = 0) : voiceLost()));
	/** The voice did not load and Play tried again. A second failure in a row goes on with the captions. */
	let lost = 0; // lines in a row whose voice did not load

	// A VOICED RUN DOCKS ITS CAPTION AT THE EDGE, even when the host asked for `'cursor'`.
	//
	// The balloon exists to save a reading trip: with a silent tour the viewer's eye has to
	// travel between the pointer and the words, so the words go next to the pointer. A voice
	// removes that trip entirely — nobody reads a caption they are being told. What is left is
	// the caption's OTHER job, the one that matters more: it is the subtitle for a viewer who
	// cannot hear the voice, and subtitle practice (BBC, ITU-R BT.1359) is unambiguous that a
	// subtitle holds a FIXED, predictable screen position. Moving one around the frame is a
	// known accessibility failure — the reader loses the place they return to after watching
	// the app.
	//
	// It is also what makes the balloon's anchoring honest. A voiced caption never hides (the
	// ear has the words, so blanking it mid-sentence robs exactly the viewer it is there for),
	// and the bubble re-anchors on the hidden -> shown edge — so a voiced bubble was placed once,
	// at the top of the beat, and then sat there while the cursor crossed the app. Measured at
	// 493px from the pointer it was supposed to be speaking for: the very defect the cursor style
	// was built to fix, surviving in the one configuration that could not hide. Re-anchoring it
	// mid-sentence would have traded that for a subtitle that jumps, which is the worse of the
	// two. Docking resolves both, and it needs no runtime state.
	const stageTheme = resolved.caption === 'cursor' && narrator.voiced ? { ...resolved, caption: 'split' as const } : resolved;

	const stage = createStage({
		root,
		onExit: () => stop('exit'),
		controls: holds ? { ...(onStray === 'pause' ? { onPause: () => pauseForUser(false) } : {}), onContinue } : undefined,
		portalRoot: opts.portalRoot ?? opts.theme?.portalRoot,
		zIndex: opts.zIndex ?? opts.theme?.zIndex,
		theme: stageTheme,
	});

	// ONE pacing object for the whole run, built from the RESOLVED theme.
	//
	// Reading the defaults off the RAW theme is a bug with a long reach, and it shipped: `Theme`
	// leaves `pacing` undefined unless a host sets it, so a `?? 'grounded'` here fired for every
	// caller while `resolveTheme` was defaulting to `'legacy'` and handing that to the stage. A
	// single run then mixed the two models — grounded caption dwell, settle and typing against
	// legacy travel and register beat — and every existing Studio tour was silently re-timed while
	// four documents said the change was opt-in. Resolve once, in one place, and pass it down.
	const pacing = resolvePacing(resolved.speed, resolved.pacing);
	let stopped = false;
	// awaitUser state: when set, the guard classifies input instead of aborting on a match.
	interface Turn {
		opts: AwaitUserOpts;
		match: (e: Event) => boolean;
		resolve: (e: Event) => void;
		/** Stop the turn's time while a right press is under way, so it cannot run out between press and release. */
		freeze: () => void;
		arm: () => void;
		stray: () => boolean;
	}
	let awaiting: Turn | null = null;
	// The app is the user's: a `handOver` body is running, or a turn matched with `keep`.
	let handed = 0;
	let kept = false;
	// Code the run calls is at work (an action, a keystroke of `type`).
	let driving = 0;
	const around = <T>(fn: () => T): T => {
		driving++;
		try {
			return fn();
		} finally {
			driving--;
		}
	};
	// After a cooperative resolve, ignore real input briefly (a double-tap's tail).
	let suppressUntil = 0;

	// The take-over guard (I2). Capture-phase; it never preventDefaults, so a real event
	// falls through to the control the viewer aimed at.
	function onUserInput(e: Event): void {
		if (stage.contains(e.target)) return; // the demo's own chrome (Exit) - ignore
		if (handed > 0 || kept) return;
		if (e.type === 'keydown' && opts.takeover?.ignoreModifierKeys) {
			const ke = e as KeyboardEvent;
			if (ke.isComposing || MODIFIER_KEYS.has(ke.key)) return;
		}
		if (awaiting) {
			// Classifier stays live: a match resolves + resumes; a NON-match is still a
			// legitimate take-over. The guard is never blinded.
			const a = awaiting;
			if (a.match(e)) {
				matched(a, e);
				return;
			}
			if (a.opts.allow?.(e)) return;
			// fall through to take-over
		} else if (performance.now() < suppressUntil) {
			return; // the tail of the just-resolved gesture
		}
		stop('takeover');
	}

	function matched(a: Turn, e: Event): void {
		if (awaiting === a) awaiting = null;
		suppressUntil = performance.now() + SUPPRESS_MS;
		if (a.opts.keep) kept = true;
		a.resolve(e);
	}

	// ── Pausing ─────────────────────────────────────────────────────────────────────────
	// Two reasons to stand still, and either is enough: the viewer paused, or the host holds the run for a reason of
	// its own (a turned phone). Each ends its own.
	let userPaused = false;
	let hold: { note?: string } | null = null;
	/** The pause is only because nobody could see the page, so seeing it again ends it. */
	let whileHidden = false;
	let note: string | undefined;
	let focusBack: HTMLElement | null = null;
	// A menu that was closing when the key came hands the focus to its button AFTER Play took it, and then Enter
	// does nothing. Play takes it back, twice for each time it was given (the menu's own button, then the page's):
	// never a fight, never a trap.
	let takeBacks = 0;
	const showPaused = (focus = false) => {
		const on = userPaused || hold != null;
		if (on) clock.pause();
		takeBacks = 0;
		stage.setPaused?.(on, { note: hold?.note ?? note, canContinue: userPaused && !hold, focus });
		takeBacks = on && focus ? 2 : 0;
		if (!on) clock.resume();
	};
	/** `focus`: the pause came from the keyboard or a screen reader, so Play takes the focus. */
	function pauseForUser(focus: boolean): void {
		if (stopped || userPaused) return;
		userPaused = true;
		const at = root.ownerDocument.activeElement as HTMLElement | null;
		focusBack = focus && at && !stage.contains(at) ? at : null;
		showPaused(focus);
	}
	function onContinue(): void {
		if (stopped || !userPaused) return;
		narrator.unlock?.(); // inside the press, before anything asynchronous
		goOn();
	}
	function goOn(): void {
		userPaused = false;
		whileHidden = false;
		note = undefined;
		takeBacks = 0;
		const back = focusBack;
		focusBack = null;
		if (back?.isConnected) back.focus({ preventScroll: true });
		showPaused();
	}
	function voiceLost(): void {
		if (onStray !== 'pause' || stopped || userPaused || lost >= VOICE_LOST.length) return;
		note = VOICE_LOST[lost++];
		pauseForUser(false);
	}
	const unseen = () => root.ownerDocument.visibilityState === 'hidden';
	/** Another tab or app in front: nobody is watching, the browser has stopped the frames, and a phone may have stopped
	 *  the sound. Back in front the run goes on by itself, unless the voice would need a press to be heard. */
	async function onVisibility(): Promise<void> {
		if (onStray !== 'pause') return;
		if (unseen()) {
			if (stopped || userPaused) return;
			pauseForUser(false);
			whileHidden = true;
			return;
		}
		if (!whileHidden) return;
		if (narrator.voiced && !(await narrator.canSpeak?.().catch(() => false))) return;
		if (!stopped && whileHidden && !unseen()) goOn();
	}

	const guardHost: GuardHost = {
		own: (n) => stage.contains(n),
		driving: () => driving > 0,
		judge(e): Verdict {
			if (clock.paused) return 'hold';
			if (handed > 0 || kept) return 'pass';
			if (awaiting) {
				if (awaiting.match(e)) return 'match';
				if (awaiting.opts.allow?.(e)) return 'pass';
			}
			return performance.now() < suppressUntil ? 'quiet' : 'hold';
		},
		began() {
			awaiting?.freeze();
			return awaiting;
		},
		landed(e, turn) {
			if (!stopped && awaiting && awaiting === turn) matched(awaiting, e);
		},
		slipped: () => awaiting?.arm(),
		stray(via: StrayVia) {
			if (stopped) return;
			if (clock.paused) {
				// The app may have taken the focus back after the pause (a menu that was still closing). A second key
				// finds Play again, so the keyboard is never left somewhere that does nothing.
				if (userPaused && via !== 'pointer') showPaused(true);
				return;
			}
			if (awaiting?.stray()) return;
			if (onStray === 'pause') pauseForUser(via !== 'pointer');
		},
		focusLeft(to) {
			if (!takeBacks || stopped) return;
			const left = takeBacks - 1;
			focusBack = to;
			showPaused(true);
			takeBacks = left;
		},
		tabbed() {
			takeBacks = 0;
		},
		escape: () => stop('exit'),
	};
	let guard: { remove(): void } | null = null;

	function addGuard(): void {
		if (holds) {
			guard = installGuard(root.ownerDocument, guardHost);
			root.ownerDocument.addEventListener('visibilitychange', onVisibility);
			return;
		}
		scopeNode.addEventListener('pointerdown', onUserInput, true);
		scopeNode.addEventListener('keydown', onUserInput, true);
	}
	function removeGuard(): void {
		guard?.remove();
		root.ownerDocument.removeEventListener('visibilitychange', onVisibility);
		scopeNode.removeEventListener('pointerdown', onUserInput, true);
		scopeNode.removeEventListener('keydown', onUserInput, true);
	}

	function stop(reason: StopReason): void {
		if (stopped) return;
		stopped = true;
		controller.abort(); // I2: instant - every in-flight await races this signal
		removeGuard();
		awaiting = null;
		stage.destroy(); // I6c: narration no-ops hereafter. Destroy BEFORE onStop (I7).
		activeRun = null;
		opts.onStop?.(reason);
	}

	// The abort-guarded actions proxy (I8): once aborted, every call is a no-op, so
	// "drive the app after the human took over" is structurally impossible.
	const actions = guardedActions(opts.actions, signal, around);

	// Run-scoped typing baseline (I9): shared across every segment + raw beat, keyed per
	// target, so a composed segment diffs against the LIVE document, not a stale seed.
	const typed = new Map<string, string>();
	const idMap = new WeakMap<object, string>();
	let idSeq = 0;
	const keyOf = (target: Target): string => {
		if (typeof target === 'string') return `s:${target}`;
		let id = idMap.get(target);
		if (!id) {
			id = `n:${++idSeq}`;
			idMap.set(target, id);
		}
		return id;
	};

	/** The host's typing, marked as the tour's own doing and not the user's. */
	const driven = (host: TypeOps): TypeOps => ({ set: (t) => around(() => host.set(t)), append: (t) => around(() => host.append(t)), ...(host.read ? { read: () => host.read?.() ?? '' } : {}) });

	async function type(target: Target, text: string, o?: TypeOpts): Promise<void> {
		if (!opts.type) throw new Error('vetrina: this run has no TypeOps, but a beat called type() - wire `type` on run()');
		if (signal.aborted) throw newAbort();
		const ops = driven(opts.type);
		const key = keyOf(target);
		const current = ops.read ? ops.read() : (typed.get(key) ?? '');
		if (current === text) return;
		const cadence = (o?.cadence ?? pacing.typeMsPerChar()) * stage.pace;
		const keep = commonPrefix(current, text);
		// Instant (no animation at all), the 'still' motion tier, or a huge insert -> set the whole
		// target at once. NOTE: 'legible' (a reduced-motion device) is deliberately NOT here — the
		// typing reveal is content cadence, not a vestibular trigger, so it keeps playing; only
		// 'still' collapses it. Instant skips even the settle wait; the others keep a short beat.
		if (o?.instant || stage.still || text.length - keep > 1600) {
			ops.set(text);
			typed.set(key, text);
			if (!o?.instant) await wait(stage.still ? 60 : 260, signal);
			return;
		}
		if (keep < current.length) {
			ops.set(text.slice(0, keep));
			await wait(90, signal);
		}
		// TYPING IS A PERFORMANCE the stage does not own — the characters land through the host's
		// own setters, so nothing in stage.ts can see it happening. Telling it explicitly is what
		// lets the cursor-anchored caption step out of the way of the field being typed into,
		// which is the one place a caption is most likely to be sitting on top of the action.
		stage.busy?.(true);
		try {
			// Reveal the tail, chunking whitespace so it reads as words; jitter each keystroke
			// +/-40%; a longer "render breath" every ~38 chars so a live preview repaints mid-type.
			const BREATH_EVERY = 38;
			let sinceBreath = 0;
			let i = keep;
			while (i < text.length) {
				let next = i + 1;
				if (/\s/.test(text[i])) while (next < text.length && /\s/.test(text[next])) next++;
				ops.append(text.slice(i, next));
				sinceBreath += next - i;
				i = next;
				if (sinceBreath >= BREATH_EVERY && i < text.length) {
					sinceBreath = 0;
					await wait(175, signal);
				} else {
					await wait(cadence * (0.7 + Math.random() * 0.6), signal);
				}
			}
			typed.set(key, text);
		} finally {
			stage.busy?.(false);
		}
	}

	function awaitUser(o: AwaitUserOpts): Promise<Event> {
		return new Promise<Event>((resolve, reject) => {
			if (signal.aborted) return reject(newAbort());
			// Everything the turn itself started (its time, a circle round the target) ends with it.
			const life = new AbortController();
			bindClock(life.signal, clock);
			let settled = false;
			let arrived = !o.from;
			let armed = 0;
			let restarts = 0;
			const settle = (then: () => void) => {
				if (settled) return;
				settled = true;
				armed++;
				signal.removeEventListener('abort', onAbort);
				life.abort();
				// Only clear the slot if it is still THIS turn's. A host may arm a newer turn before an older one
				// times out, and clearing the newer one would make the user's correct press a stray one.
				if (awaiting === mine) awaiting = null;
				then();
			};
			const onAbort = () => settle(() => reject(newAbort()));
			signal.addEventListener('abort', onAbort, { once: true });
			const mine: Turn = {
				opts: o,
				match: o.match,
				resolve: (e) => settle(() => resolve(e)),
				freeze: () => void armed++,
				arm() {
					const my = ++armed;
					if (settled || !arrived || o.timeout == null) return;
					wait(o.timeout, life.signal).then(
						() => {
							if (my !== armed) return;
							if ((o.onTimeout ?? 'abort') === 'resume') return settle(() => resolve(new Event('vetrina:timeout')));
							settle(() => reject(newAbort()));
							stop('exit');
						},
						() => {},
					);
				},
				stray() {
					if (!o.hint || o.target == null) return false;
					stage.say(o.hint);
					if (!arrived) return true; // the cursor is still on its way there, which is the pointing
					stage.gesture('circle', o.target, life.signal).catch(() => {});
					if (restarts < 2) {
						restarts++;
						mine.arm();
					}
					return true;
				},
			};
			awaiting = mine;
			mine.arm();
			o.from?.then(
				() => {
					arrived = true;
					mine.arm();
				},
				() => {}, // the run ended on the way there
			);
			if (o.alive) void watchAlive(o.alive, life.signal, () => mine.resolve(new Event('vetrina:gone')));
		});
	}

	/** Look a few times a second; a control that only re-rendered is back long before this gives up on it. */
	async function watchAlive(alive: () => boolean, life: AbortSignal, gone: () => void): Promise<void> {
		try {
			for (let misses = 0; misses < 5; misses = alive() ? 0 : misses + 1) await wait(300, life);
			gone();
		} catch {
			// The turn ended first.
		}
	}

	async function handOver<T>(body: () => Promise<T>): Promise<T> {
		handed++;
		try {
			return await body();
		} finally {
			handed--;
			if (handed === 0) kept = false;
		}
	}

	// The stage still needs to know, so a host that built its own cursor-anchored stage keeps the
	// don't-step-aside behavior; `run()` itself has already docked the caption above.
	stage.setVoiced?.(narrator.voiced);
	const ctx: RunContext<A> = { stage, actions, signal, type, awaitUser, handOver, narrator, pacing, ...(opts.record ? { recorder: opts.record } : {}) };

	const handle: RunHandle = {
		get active() {
			return !stopped;
		},
		stop: () => stop('exit'),
		get paused() {
			return !stopped && clock.paused;
		},
		pause(o) {
			if (stopped) return;
			if (!o?.hold) {
				whileHidden = false; // asked for, so the page coming back does not lift it
				return pauseForUser(false);
			}
			hold = { note: o.note };
			showPaused();
		},
		resume() {
			if (stopped || !hold) return;
			hold = null;
			showPaused();
		},
	};
	activeRun = handle;
	addGuard();

	// Kick off - wrapped so a SYNCHRONOUS throw in `play` still tears down (I6b).
	Promise.resolve()
		.then(async () => {
			await wait(stage.reduced ? 120 : 400, signal);
			if (opts.intro !== false) await stage.intro(signal); // I9: intro is the runner's, once per run
			await play(ctx);
			stop('complete');
		})
		.catch((err) => {
			if (isAbortError(err)) return; // stop() already ran (take-over / exit / timeout)
			stop('error');
		});

	return handle;
}
