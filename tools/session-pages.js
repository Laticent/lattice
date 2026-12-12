/**
 * Is a saved run of `list_sessions` pages enough to judge who is live? Pure.
 *
 * `list_sessions` returns the newest sessions first, 20 to 100 a page. Paging to the end costs a call
 * per page and the fleet keeps hundreds of archived sessions, so the rule (owner's plan #4058, slice H,
 * and #4084's paging fix) is:
 *   1. Stop at the first page whose rows are ALL archived: sessions below it are older and, almost
 *      always, archived too.
 *   2. "Almost" is the gap: a long-lived session (a standing desk, a command center) can sit below
 *      archived pages, because a session's place in the list is its creation time, not its last
 *      activity. So every session an open handoff NAMES and the pages did not show is read with
 *      `get_session`, and that read is the verdict for it.
 *
 * Accepts the raw tool shape (`{ccr: {...}}`) or the unwrapped one, for a page and for a session.
 */

const unwrap = (x) => (x && typeof x === 'object' && x.ccr ? x.ccr : x);

/** The rows of one page: `data`, `sessions` or `items`, whichever the saved page carries. */
function pageRows(page) {
  const p = unwrap(page) || {};
  const rows = p.data || p.sessions || p.items || [];
  return Array.isArray(rows) ? rows.map(unwrap) : [];
}

/** True when a session row is archived (its status or bucket says so). */
function isArchived(row) {
  const r = unwrap(row) || {};
  return /ARCHIVED/i.test(String(r.session_status || r.status || '')) || /ARCHIVED/i.test(String(r.status_bucket || '')) || r.archived === true;
}

/**
 * Judge a run of pages against the sessions open handoffs name.
 * @param {object[]} pages saved `list_sessions` results, in the order they were read
 * @param {string[]} named session ids that open handoffs name
 * @param {Record<string, object>} [reads] saved `get_session` results by id
 * @returns {{complete: boolean, stopReason: string|null, need: string[], sessions: Map<string, object>}}
 *   `need` lists each call still to make (empty when complete); `sessions` maps id to the newest row
 */
function judgePages(pages, named = [], reads = {}) {
  const sessions = new Map();
  const need = [];
  let stopReason = null;
  for (let i = 0; i < pages.length; i++) {
    const rows = pageRows(pages[i]);
    for (const r of rows) if (r?.id && !sessions.has(r.id)) sessions.set(r.id, r);
    if (rows.length && rows.every(isArchived)) {
      stopReason = `page ${i + 1} is all archived`;
      break;
    }
    const p = unwrap(pages[i]) || {};
    if (!p.has_more) {
      stopReason = `page ${i + 1} is the last (has_more: false)`;
      break;
    }
  }
  if (!stopReason) {
    const last = unwrap(pages[pages.length - 1]) || {};
    need.push(pages.length ? `list_sessions after_id=${last.last_id || '?'} (page ${pages.length} has more, and none so far is all archived)` : 'list_sessions (no page saved)');
  }
  // A get_session read is newer than any list row, so it wins.
  for (const id of named) {
    const read = unwrap(reads[id]);
    if (read?.id) sessions.set(id, read);
    else if (!sessions.has(id)) need.push(`get_session ${id} (an open handoff names it and no page showed it)`);
  }
  return { complete: need.length === 0, stopReason, need, sessions };
}

module.exports = { judgePages, isArchived, pageRows, unwrap };
