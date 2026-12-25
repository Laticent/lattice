// The Studio's model spend + preference kernel — pure, DOM-free, Node-loadable.
//
// Split out of the Drawing Board's `drawing-board-settings.js` when the Studio took
// ownership of the AI cluster (engineering/decisions/2026-07-03-studio-succession.md
// §3). Everything here is storage + arithmetic: the OpenRouter preference readers, the
// per-Feybon spend tally, the budget gauge, and the two tier helpers. The DOM panel
// (`createModelSettings`) stayed behind on the frozen surface and dies with it.
//
// The storage KEYS keep their Drawing Board `-db-` names deliberately — they are user data
// (§3, "storage names are user data, not code"); renaming them would orphan a real
// user's budget, spend history, and standing instructions. The product rename moved
// them to the new name once, with the rest of the owner's saved data.

// OpenRouter Converse controls (written by the settings UI, READ by the chat).
// Module-scope so `chatComplete` can import the readers and feed them into the
// request — the controls are useless until the chat actually consumes them.
export const OR_CACHE_KEY = 'feybon-db-or-cache'; // prompt-caching opt-out (default on)
// NOTE: the Drawing-Board-era standing-instructions key ('feybon-db-architect-instructions')
// used to be read here. The Studio keeps its own instructions in `feybon-studio-instructions`
// (studio-store) and deliberately does NOT adopt the old one (see mastro.ts), so the reader
// and the key were removed rather than left looking live — governance's "delete everything"
// clears the orphaned key.
const DEDUP_KEY = 'feybon-db-dedup'; // component-gen dedup suggestions (default on)
export const readCachingEnabled = () => { try { return localStorage.getItem(OR_CACHE_KEY) !== 'off'; } catch { return true; } };
// The opt-out needs a WRITER on a surviving surface. Its only one was the Drawing Board's
// settings panel, which died with that route — leaving anyone who had ever ticked it off
// stuck paying full input price on every turn with no way back. The Studio's Workspace
// sheet owns the control now.
export const writeCachingEnabled = (on) => { try { localStorage.setItem(OR_CACHE_KEY, on ? 'on' : 'off'); } catch { /* unavailable */ } };
// When on (default), AI component generation suggests near-duplicate components
// before generating, so the author reuses rather than bloats the catalog (§5/§8).
export const readDedupEnabled = () => { try { return localStorage.getItem(DEDUP_KEY) !== 'off'; } catch { return true; } };
export const writeDedupEnabled = (on) => { try { localStorage.setItem(DEDUP_KEY, on ? 'on' : 'off'); } catch { /* unavailable */ } };
// The component-generation EFFORT dial (2026-07-19-component-effort-dial.md): how many
// design self-refine rounds run after generation. The lever is effort, not spend —
// low (today's one-shot) · medium (DEFAULT — one refine) · high · maximum. Persisted
// per browser. The user-facing default lives HERE; `generateLayout`'s `?? 'low'` is
// only a programmatic fallback for a caller that passes no effort at all.
const EFFORT_KEY = 'feybon-db-component-effort';
const EFFORTS = ['low', 'medium', 'high', 'maximum'];
export const readLayoutEffort = () => { try { const v = localStorage.getItem(EFFORT_KEY); return EFFORTS.includes(v) ? v : 'medium'; } catch { return 'medium'; } };
export const writeLayoutEffort = (level) => { try { if (EFFORTS.includes(level)) localStorage.setItem(EFFORT_KEY, level); } catch { /* unavailable */ } };

// Per-Feybon spend tally — accumulated locally from each reply's authoritative
// `usage.cost` (USD). All-time persists (localStorage); session resets per tab
// (sessionStorage). recordSpend is called by the chat; the settings strip reads it.
const SPEND_TOTAL_KEY = 'feybon-db-spend-total';
const SPEND_SESSION_KEY = 'feybon-db-spend-session';
const SPEND_TOTAL_TOK_KEY = 'feybon-db-spend-total-tok';
const SPEND_SESSION_TOK_KEY = 'feybon-db-spend-session-tok';
// `globalThis.localStorage` is `undefined` (not a ReferenceError) when absent (Node),
// and the guards keep these fs-free + crash-free off the browser.
const addTo = (store, key, n) => { try { if (store) store.setItem(key, String((Number(store.getItem(key)) || 0) + n)); } catch {} };
const readN = (store, key) => { try { return store ? Number(store.getItem(key)) || 0 : 0; } catch { return 0; } };
// Per SELECTION, this session (2026-11-08-studio-ai-routes-ux.md, Spend): what each use spent on
// each route, so Workspace › AI can say "Chat · OpenRouter $0.21, Image reader · Gemini $0.04".
// Keyed `<use>|<route>`; a caller that does not name its use is the chat model on its route.
const SPEND_BY_USE_KEY = 'feybon-studio-spend-by-use';
let currentChatRoute = () => '';
/** The chat selection's route, for spend a caller does not attribute itself (set by mastro-model). */
export function setChatRouteReader(fn) { currentChatRoute = fn; }
function bookUse(use, cost) {
  const ss = globalThis.sessionStorage;
  if (!ss || !(cost > 0)) return;
  try {
    const kind = use?.kind ?? 'chat';
    const route = use?.route ?? currentChatRoute() ?? '';
    const k = `${kind}|${route}`;
    const all = JSON.parse(ss.getItem(SPEND_BY_USE_KEY) || '{}');
    all[k] = (Number(all[k]) || 0) + cost;
    ss.setItem(SPEND_BY_USE_KEY, JSON.stringify(all));
  } catch {}
}
/** This session's spend per use and route: [{ kind: 'chat' | 'image' | 'voice', route, usd }], largest first. */
export function readSpendByUse() {
  try {
    const all = JSON.parse(globalThis.sessionStorage?.getItem(SPEND_BY_USE_KEY) || '{}');
    return Object.entries(all).map(([k, usd]) => { const [kind, route] = k.split('|'); return { kind, route, usd: Number(usd) || 0 }; }).filter((r) => r.usd > 0).sort((a, b) => b.usd - a.usd);
  } catch { return []; }
}

/** @param {number} cost @param {number} [tokens] @param {string} [deckId] @param {{ kind: 'chat' | 'image' | 'voice', route: string }} [use] */
export function recordSpend(cost, tokens = 0, deckId, use) {
  // Cost and tokens are recorded independently — a free model bills $0 but still
  // burns tokens, so the token tally must not be gated on a positive cost.
  const ls = globalThis.localStorage;
  const ss = globalThis.sessionStorage;
  const c = Number(cost);
  if (Number.isFinite(c) && c > 0) { addTo(ls, SPEND_TOTAL_KEY, c); addTo(ss, SPEND_SESSION_KEY, c); }
  const t = Number(tokens);
  if (Number.isFinite(t) && t > 0) { addTo(ls, SPEND_TOTAL_TOK_KEY, t); addTo(ss, SPEND_SESSION_TOK_KEY, t); }
  bookLedger(c > 0 ? c : 0, t > 0 ? t : 0, deckId);
  if (Number.isFinite(c)) bookUse(use, c);
}

// A SIGNED correction to the running cost tally. Unlike recordSpend (which only ever
// ACCUMULATES a positive charge), this can be NEGATIVE — used to reconcile an aborted
// turn's estimate to its authoritative cost, which is often LOWER than the estimate
// (prompt caching), so the gauge must be able to true DOWN, not only up. Each store is
// floored at 0 so a correction can never drive the tally negative.
export function adjustSpend(costDelta, deckId) {
  const d = Number(costDelta);
  if (!Number.isFinite(d) || d === 0) return;
  const bump = (store, key) => { try { if (store) store.setItem(key, String(Math.max(0, (Number(store.getItem(key)) || 0) + d))); } catch {} };
  bump(globalThis.localStorage, SPEND_TOTAL_KEY);
  bump(globalThis.sessionStorage, SPEND_SESSION_KEY);
  bookLedger(d, 0, deckId);
}

// The ledger: the same charges as the tally above, bucketed by LOCAL day and deck, so the chat
// can answer "this deck" and "today" without a second source of truth. A bucket per (day, deck)
// rather than a row per call keeps it a few hundred bytes a day. `setSpendDeck` names the deck
// the next charges belong to (the Studio sets it when the active deck changes); a charge made
// with none set books under LEDGER_NO_DECK. Days older than LEDGER_KEEP_DAYS are dropped on write.
export const SPEND_LEDGER_KEY = 'feybon-db-spend-ledger';
export const LEDGER_NO_DECK = '_';
const LEDGER_KEEP_DAYS = 120;
let ledgerDeck = LEDGER_NO_DECK;
export function setSpendDeck(deckId) { ledgerDeck = deckId ? String(deckId) : LEDGER_NO_DECK; }
/** The deck charges book under right now. A call that outlives a deck switch (a turn keeps running; a Stop reconciles later) reads this
 *  when it STARTS and passes it to recordSpend/adjustSpend, so its charges stay with the deck that made them. */
export const getSpendDeck = () => ledgerDeck;
/** A local calendar day as YYYY-MM-DD. "Today" is the author's today, not UTC's. */
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function readLedgerRaw() {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(SPEND_LEDGER_KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
function bookLedger(cost, tokens, deckId) {
  if (!cost && !tokens) return;
  const ls = globalThis.localStorage;
  if (!ls) return;
  try {
    const led = readLedgerRaw();
    const day = (led[dayKey()] ||= {});
    const cell = (day[deckId ? String(deckId) : ledgerDeck] ||= [0, 0]);
    cell[0] = Math.max(0, (Number(cell[0]) || 0) + cost);
    cell[1] = Math.max(0, (Number(cell[1]) || 0) + tokens);
    const cutoff = dayKey(new Date(Date.now() - LEDGER_KEEP_DAYS * 86400000));
    for (const k of Object.keys(led)) if (k < cutoff) delete led[k];
    ls.setItem(SPEND_LEDGER_KEY, JSON.stringify(led));
  } catch { /* storage full or unavailable: the tally above still counts */ }
}
/** What was spent today (every deck) and on one deck (every day still kept). */
export function readLedger(deckId, now = new Date()) {
  const led = readLedgerRaw();
  let today = 0, deck = 0, todayTokens = 0, deckTokens = 0;
  const t = dayKey(now);
  for (const [day, decks] of Object.entries(led)) {
    for (const [id, cell] of Object.entries(decks || {})) {
      const c = Number(cell?.[0]) || 0, k = Number(cell?.[1]) || 0;
      if (day === t) { today += c; todayTokens += k; }
      if (id === deckId) { deck += c; deckTokens += k; }
    }
  }
  return { today, deck, todayTokens, deckTokens, keepDays: LEDGER_KEEP_DAYS };
}

export function readSpend() {
  const ls = globalThis.localStorage;
  const ss = globalThis.sessionStorage;
  return {
    total: readN(ls, SPEND_TOTAL_KEY),
    session: readN(ss, SPEND_SESSION_KEY),
    totalTokens: readN(ls, SPEND_TOTAL_TOK_KEY),
    sessionTokens: readN(ss, SPEND_SESSION_TOK_KEY),
  };
}

// Budgeting & alerting. The budget is anchored to the user's real OpenRouter credit
// (the ceiling), with an OPTIONAL tighter self-cap on this app's session spend. The
// unit is dollars; the warning fires at 80%; enforcement is the user's choice —
// 'alert' (toast only) or 'stop' (block new sends at 100%). Settings WRITE these;
// the chat READS them per turn.
export const BUDGET_CAP_KEY = 'feybon-db-budget-cap'; // optional self-cap on session app spend ($); 0/empty = off
export const BUDGET_MODE_KEY = 'feybon-db-budget-mode'; // 'alert' | 'stop'
export const BUDGET_FLOOR_KEY = 'feybon-db-budget-floor'; // warn when OpenRouter balance < $X (for no-limit keys)
const BUDGET_WARN_FRAC = 0.8; // the agreed buffer — warn at 80% of the cap/limit
const numPref = (k) => { try { const n = Number(localStorage.getItem(k)); return Number.isFinite(n) && n > 0 ? n : 0; } catch { return 0; } };
export const readBudgetCap = () => numPref(BUDGET_CAP_KEY);
export const readBudgetFloor = () => numPref(BUDGET_FLOOR_KEY);
export const readBudgetMode = () => { try { return localStorage.getItem(BUDGET_MODE_KEY) === 'stop' ? 'stop' : 'alert'; } catch { return 'alert'; } };

// PURE budget evaluation — no DOM, no storage. Combines two independent gauges and
// returns the worst severity: the optional self-cap (this session's app spend) and
// the OpenRouter credit ceiling (low when ≤20% of a known limit, or ≤ the floor).
// `level`: 'ok' | 'warn' | 'over'; `blocked` is true only when over AND mode==='stop'.
/** @param {{ sessionSpend?: number, cap?: number, mode?: string, account?: ({ remaining?: number|null, limit?: number|null }|null), floor?: number }} [o] */
export function budgetStatus({ sessionSpend = 0, cap = 0, mode = 'alert', account = null, floor = 0 } = {}) {
  let level = 'ok';
  const reasons = [];
  const bump = (l) => { if (l === 'over' || (l === 'warn' && level === 'ok')) level = l; };
  if (cap > 0) {
    if (sessionSpend >= cap) { bump('over'); reasons.push(`session spend $${sessionSpend.toFixed(2)} reached your $${cap.toFixed(2)} cap`); }
    else if (sessionSpend >= BUDGET_WARN_FRAC * cap) { bump('warn'); reasons.push(`${Math.round((sessionSpend / cap) * 100)}% of your $${cap.toFixed(2)} session cap used`); }
  }
  if (account && account.remaining != null) {
    const r = account.remaining;
    if (r <= 0) { bump('over'); reasons.push('OpenRouter credit is exhausted'); }
    else {
      const lowByLimit = account.limit != null && account.limit > 0 && r <= (1 - BUDGET_WARN_FRAC) * account.limit;
      const lowByFloor = floor > 0 && r <= floor;
      if (lowByLimit || lowByFloor) { bump('warn'); reasons.push(`OpenRouter credit low ($${r.toFixed(2)} left)`); }
    }
  }
  return { level, blocked: level === 'over' && mode === 'stop', message: reasons.join('; ') || null };
}



// Human label for the active generation tier.
export function tierLabel(a) {
  if (!a.modelOn) return 'Deterministic (AI off)';
  if (a.generation === 'openrouter') return 'Cloud AI (OpenRouter)';
  if (a.generation === 'webllm') return 'WebLLM (on-device)';
  if (a.generation === 'prompt-api') return 'Built-in AI (on-device)';
  if (a.generation === 'transformers') return 'On-device AI (universal)';
  if (a.generation === 'mock') return 'Mock (testing)';
  return 'Deterministic floor';
}
