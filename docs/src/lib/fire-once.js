// FIRE ONCE: a button that applies a fix runs it once. A second tap or click on it does nothing, and the button shows it
// is spent (`disabled`) from the moment the first press lands (owner, 2026-12-12: "we should absolutely not allow double
// tap/click … this type of guard needs to be global").
//
// Why a guard of our own. CodeMirror's lint buttons run their action on `mousedown` AND `click` and drop only a repeat
// inside 100 ms, so a second press 101 ms later applies the fix again: the diagnostic it finds is still in the state
// until the next lint pass replaces it. Our own buttons in a lint tooltip (thin-card-fix.ts) and the Coach's had no guard
// at all, and the Coach's Fix spends on the author's key.
//
// Two layers, one rule:
//   - `onceAll(actions)`: the actions of ONE diagnostic share one shot. Whatever presses them (a mouse, a finger, Enter,
//     the lint panel's access keys), the first apply wins and the rest are no-ops. THIS is the guarantee, and every
//     linter returns through `onceDiagnostics`, which applies it to every card: CodeMirror runs an action on a press's mousedown AND its click, so one press
//     held past 100 ms reaches the action twice, and only `onceAll` turns the second into a no-op.
//   - `guardFireOnce(doc)`: one capture-phase listener on the document for every `.cm-diagnosticAction` (CodeMirror's
//     buttons and ours, in any editor) and every `[data-fire-once]` element. It shows the button spent: the first press
//     goes through, the button is then `disabled`, and every LATER press on it is stopped before any handler sees it.
// React buttons use `FireOnceButton` (components/ui/fire-once-button.tsx), the same rule in React's own state.

/** What the guard matches: CodeMirror's lint action buttons, ours in the same class, and any opted-in element. */
export const FIRE_ONCE_SELECTOR = '.cm-diagnosticAction, [data-fire-once]';

/**
 * The actions of one diagnostic, sharing one shot: the first `apply` runs, every later one (of any of them) does
 * nothing. Returns new action objects; `actions` is not changed.
 * @template {{ apply: (...args: any[]) => unknown }} A
 * @param {A[]} actions
 * @returns {A[]}
 */
export function onceAll(actions) {
	let spent = false;
	return actions.map((a) => ({
		...a,
		apply(...args) {
			if (spent) return;
			spent = true;
			return a.apply.apply(this, args);
		},
	}));
}

/**
 * Give every diagnostic's actions their one shot (`onceAll`), in place, and return the list. A linter returns through
 * this, so no producer of lint actions can forget it: the Studio's editor and the Playground's both do.
 * @template {object} D
 * @param {D[]} diagnostics
 * @returns {D[]}
 */
export function onceDiagnostics(diagnostics) {
	for (const d of diagnostics) {
		const card = /** @type {{ actions?: Array<{ apply: (...args: any[]) => unknown }> }} */ (d);
		if (card.actions?.length) card.actions = onceAll([...card.actions]);
	}
	return diagnostics;
}

/** Show a button as spent. `aria-disabled` too, for a screen reader that reads the state rather than the attribute. */
function spend(el) {
	if ('disabled' in el) el.disabled = true;
	el.setAttribute('aria-disabled', 'true');
}

const guarded = new WeakSet();

/**
 * Install the document-wide guard once per document (idempotent). Per button:
 *   - the first `mousedown` passes (CodeMirror applies on it), a second one is stopped;
 *   - the first `click` passes (our buttons and React apply on it, and so does a keyboard Enter or Space), and the
 *     button is spent right after it, so the click's own handler still runs;
 *   - a press whose click never comes (the pointer slid off) spends the button once its `mouseup` has been handled.
 * A button replaced by a new element (a new tooltip, a re-rendered card) starts fresh: the state is per element.
 * @param {Document} doc
 */
export function guardFireOnce(doc) {
	if (!doc || guarded.has(doc)) return;
	guarded.add(doc);
	/** @type {WeakMap<Element, { down: boolean, done: boolean }>} */
	const state = new WeakMap();
	const target = (e) => (e.target instanceof doc.defaultView.Element ? e.target.closest(FIRE_ONCE_SELECTOR) : null);
	const stop = (e) => {
		e.preventDefault();
		e.stopImmediatePropagation();
	};
	const of = (el) => {
		let s = state.get(el);
		if (!s) state.set(el, (s = { down: false, done: false }));
		return s;
	};
	doc.addEventListener(
		'mousedown',
		(e) => {
			// The primary button only: a right-click opens a menu and delivers no click, so it would spend a button that
			// applies on click (thin-card-fix.ts) without applying anything.
			if (e.button !== 0) return;
			const el = target(e);
			if (!el) return;
			const s = of(el);
			if (s.down || s.done) return stop(e);
			s.down = true;
		},
		true,
	);
	doc.addEventListener(
		'click',
		(e) => {
			const el = target(e);
			if (!el) return;
			const s = of(el);
			if (s.done) return stop(e);
			s.done = true;
			// After this click's own handlers: a button disabled now would never deliver it.
			doc.defaultView.setTimeout(() => spend(el), 0);
		},
		true,
	);
	doc.addEventListener(
		'mouseup',
		(e) => {
			if (e.button !== 0) return;
			const el = target(e);
			if (!el) return;
			const s = of(el);
			if (!s.down || s.done) return;
			// A click, if one comes, is dispatched right after this mouseup: let it through, then spend the button.
			doc.defaultView.setTimeout(() => {
				if (s.done) return;
				s.done = true;
				spend(el);
			}, 0);
		},
		true,
	);
}
