/**
 * lib/core/ffm-version.js — read a deck's `ffm:` line (FFM 1.0 §2.1, the version line).
 *
 * A deck MAY state the FFM version it was written for: `ffm: 1.0`. A deck that states none is read
 * as FFM 1.0. A reader reads any minor of a major it implements, and refuses a major it does not,
 * with a message that this reader cannot read it (spec/EXTENDING-1.0.md §6). This reader implements
 * FFM 1.x.
 *
 * One kernel, three callers (HARD RULE #1): lint-core reports the line (`ffm-version`), the engine renders a
 * refusal notice in place of the deck (`ffmRefusalOf`), and the command line stops before it writes a file. Pure and
 * fs-free.
 */
/** The FFM major version this reference implementation reads. */
const FFM_MAJOR = 1;

/**
 * Read the value of an `ffm:` line, as `frontMatterValue` returns it (a string, or null when the
 * deck has no such line).
 * @param {string|null|undefined} value
 * @returns {{ stated: boolean, raw: string|null, ok: boolean, major: number|null, minor: number|null,
 *   problem: null|'malformed'|'newer-major'|'older-major' }}
 */
function readFfmVersion(value) {
  // An empty line, or YAML's null (`~`, `null`), states no version: the deck is FFM 1.0.
  if (value === null || value === undefined || ['', '~', 'null'].includes(String(value).trim().toLowerCase())) {
    return { stated: false, raw: null, ok: true, major: FFM_MAJOR, minor: 0, problem: null };
  }
  const raw = String(value).trim();
  // major.minor, with an optional patch (EXTENDING §7 defines patch versions).
  const m = /^(\d+)(?:\.(\d+))?(?:\.\d+)?$/.exec(raw);
  if (!m) {
    // Not a version, but a value that names another major (`v2`, `+2`, `2.x`) is still refused, never read as 1.0.
    const lead = /^[v+]?(\d+)/i.exec(raw);
    if (lead && Number(lead[1]) !== FFM_MAJOR) {
      const major = Number(lead[1]);
      return { stated: true, raw, ok: false, major, minor: null, problem: major > FFM_MAJOR ? 'newer-major' : 'older-major' };
    }
    return { stated: true, raw, ok: false, major: null, minor: null, problem: 'malformed' };
  }
  const major = Number(m[1]);
  const minor = m[2] === undefined ? 0 : Number(m[2]);
  if (major === FFM_MAJOR) return { stated: true, raw, ok: true, major, minor, problem: null };
  return { stated: true, raw, ok: false, major, minor, problem: major > FFM_MAJOR ? 'newer-major' : 'older-major' };
}

/** The sentence an author reads when the line is wrong; null when it is fine. */
function ffmVersionMessage(v) {
  if (v.ok) return null;
  if (v.problem === 'malformed') return `\`ffm: ${v.raw}\` isn't a version; write it as major.minor, like \`ffm: 1.0\`.`;
  return `This deck says it is FFM ${v.raw}, and this Feybon reads FFM ${FFM_MAJOR}.x. A deck of another major version needs a Feybon that reads it.`;
}

/**
 * The refusal for a whole deck, or null when this reader reads it. Every surface refuses the same way because the
 * engine asks this (lib/engine/index.js `render`), and the command line asks it before it writes a file.
 * @param {string} markdown the deck source
 * @returns {null|{ message: string, theme: string|null, problem: string }}
 */
function ffmRefusalOf(markdown) {
  if (typeof markdown !== 'string') return null;
  const { frontMatterValue } = require('./front-matter-key');
  const fm = (markdown.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
  if (!fm) return null;
  const v = readFfmVersion(frontMatterValue(fm, 'ffm'));
  // A malformed line is refused too, never read as 1.0 (EXTENDING §6): a deck that meant another major must not render wrong.
  if (v.ok) return null;
  return { message: ffmVersionMessage(v), theme: frontMatterValue(fm, 'palette'), problem: v.problem };
}

module.exports = { FFM_MAJOR, readFfmVersion, ffmVersionMessage, ffmRefusalOf };
