// The Nostr relays Live finds peers through: ONE list, read by two places that must agree.
//   - live-controller.ts hands it to the Trystero transport (Tavola's `relayUrls`), so a session joins exactly these;
//   - scripts/csp.mjs puts each one in the Studio's `connect-src` (SOCKET_ORIGINS), the only `wss:` sources the site's
//     policy names (#22: engineering/decisions/2026-12-11-studio-csp.md §8 has each entry's justification).
// A relay only carries the encrypted offers that start a session (the room password seals them) and never the deck,
// which goes browser to browser over WebRTC. Trystero announces on every relay and needs only one to answer.
//
// Picked by measurement, not taken from Trystero's own list: that list is 29 volunteer relays from which Trystero
// derives 5 by the app id, and on 2026-12-14 one of those 5 did not answer and two dropped from a quarter to over half
// of the events.
// Each relay here delivered Trystero's ephemeral signed event to a second socket in every one of 20 browser rounds and
// in at least 19 of 20 rounds of an earlier Node run on 2026-12-14, out of 11 relays measured (§8 of the note above; the script is
// tools/live-relay-check.mjs). CHANGING THIS LIST IS A POLICY CHANGE: re-measure, and update §8.

/** @type {readonly string[]} */
export const LIVE_RELAYS = Object.freeze(['wss://relay.primal.net', 'wss://relay.snort.social', 'wss://offchain.pub', 'wss://relay.piazza.today', 'wss://relay.hackshed.dev']);
