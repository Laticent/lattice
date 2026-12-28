// An edit session's own changes, tracked so `cancel` can put back exactly those and keep everyone else's
// (engineering/decisions/2026-10-27-filo-undo-history.md §2.1, the edit session).
//
// The tracker keeps REGIONS: stretches of the current text the session wrote, each with the text that stood
// there before the session touched it. A session change that touches a region (overlapping or adjacent) merges
// into it, so a run of typing is one region. A change from another origin either sits clear of every region,
// and the regions shift past it, or touches one, and the tracker is spoiled: a revert would have to guess
// which side's text wins, so it refuses instead. "Touches" includes sitting right against a region's edge, which
// refuses a few cancels that could have worked, but never produces a text a person did not write.
//
// Pure: no history, no clock. `History` feeds it every patch while a session is open.

import { type Patch, unsliced } from './patch.js';

interface Region {
	/** [s, e) in the current text: what the session wrote there. */
	s: number;
	e: number;
	/** The text that stood there before the session. */
	old: string;
}

export class SessionTracker {
	private regions: Region[] = [];
	/** Another origin's change touched the session's text, or the history moved under it (an undo, a restore). */
	spoiled = false;

	/** Record `patch`, made against `text`. `own`: the session's origin wrote it. */
	apply(patch: Patch, text: string, own: boolean): void {
		if (this.spoiled) return;
		// A patch's changes are in offsets of `text`; walk them left to right in offsets of the text as it changes.
		let shift = 0;
		let cur = text;
		for (const c of patch) {
			const f = c.from + shift;
			const t = c.to + shift;
			if (own) this.own(cur, f, t, c.insert);
			else if (!this.foreign(f, t, c.insert.length)) {
				this.spoiled = true;
				return;
			}
			cur = cur.slice(0, f) + c.insert + cur.slice(t);
			shift += c.insert.length - (c.to - c.from);
		}
	}

	private own(text: string, f: number, t: number, insert: string): void {
		const delta = insert.length - (t - f);
		const touching = this.regions.filter((r) => r.s <= t && r.e >= f);
		let s = f;
		let e = t;
		for (const r of touching) {
			s = Math.min(s, r.s);
			e = Math.max(e, r.e);
		}
		// What stood on [s, e) before the session: the current text, with each touched region's old text put back.
		let old = '';
		let pos = s;
		for (const r of touching.sort((a, b) => a.s - b.s)) {
			old += text.slice(pos, r.s) + r.old;
			pos = r.e;
		}
		old += text.slice(pos, e);
		const rest = this.regions.filter((r) => !touching.includes(r));
		for (const r of rest) {
			if (r.s >= t) {
				r.s += delta;
				r.e += delta;
			}
		}
		const merged: Region = { s, e: e + delta, old: unsliced(old) };
		const now = text.slice(s, f) + insert + text.slice(t, e);
		// A change typed and taken back leaves nothing to revert.
		if (now !== old) rest.push(merged);
		this.regions = rest.sort((a, b) => a.s - b.s);
	}

	/** False when the change touches a region. */
	private foreign(f: number, t: number, inserted: number): boolean {
		if (this.regions.some((r) => f <= r.e && t >= r.s)) return false;
		const delta = inserted - (t - f);
		for (const r of this.regions) {
			if (r.s >= t) {
				r.s += delta;
				r.e += delta;
			}
		}
		return true;
	}

	/** True when the session changed nothing that is still there. */
	get empty(): boolean {
		return this.regions.length === 0;
	}

	/** `text` with every region put back as it was, or null when spoiled. */
	revert(text: string): string | null {
		if (this.spoiled) return null;
		let out = text;
		for (const r of [...this.regions].sort((a, b) => b.s - a.s)) out = out.slice(0, r.s) + r.old + out.slice(r.e);
		return out;
	}
}
