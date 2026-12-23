/**
 * The stderr line the CLI prints when the deck-wide `class:` register refuses a token
 * (lib/core/deck-class-register.js `deckClassRefusal`). CLI-only, so the browser engine,
 * which bundles the register, does not carry these sentences.
 *
 * It branches on the register's reasons and throws on any other: when a reason is renamed,
 * a test fails here instead of the CLI printing the wrong advice
 * (test/unit/core/deck-class-register.test.js).
 */

/**
 * @param {{token: string, reason: 'layout'|'color-mode'}} refusal
 * @returns {string}
 */
function deckClassRefusalWarning({ token, reason }) {
  if (reason === 'layout') {
    return `warning: deck-wide \`class: ${token}\` names a LAYOUT — it is ignored (every slide would be a ${token} slide). Name it per slide with <!-- @meta{${token}} -->, or once for a run with <!-- @meta{${token}, carry} -->.`;
  }
  if (reason === 'color-mode') {
    return `warning: deck-wide \`class: ${token}\` is superseded by \`color-mode:\` — it is dropped, not merged. Remove it from the class list.`;
  }
  throw new Error(`deckClassRefusalWarning: unknown reason ${JSON.stringify(reason)}`);
}

module.exports = { deckClassRefusalWarning };
