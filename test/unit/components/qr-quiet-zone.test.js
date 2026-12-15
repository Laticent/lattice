/**
 * Unit: every Lattice QR code carries the 4-module quiet zone ISO/IEC 18004 requires (followups 2727-p2 item 1).
 *
 * A QR symbol is 17 + 4v modules wide (v = 1..40), so with a quiet zone of q modules a side the SVG's viewBox is
 * 17 + 4v + 2q wide. With q = 4 that width minus 8 is 1 more than a multiple of 4 and at least 21; with the old q = 3
 * it is 3 more, so the check fails on the old encoder. Both entry points are covered: the encoder itself and the
 * card encoder every host (contact, wifi, gift-card, the `qr` variant, video) goes through.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { qrSvg, QUIET_ZONE } = require('../../../lib/components/connect/_qr-card/qr');
const { encode } = require('../../../lib/components/connect/_qr-card/qr-card');

const PAYLOADS = ['https://example.com/qr-test', 'WIFI:T:WPA;S:Test;P:test-pass;;', 'x'.repeat(120)];
const width = (svg) => Number(svg.match(/viewBox="0 0 (\d+) \d+"/)[1]);
const symbolOf = (w) => w - 2 * 4; // the standard, not the constant under test

test('the quiet zone is 4 modules', () => assert.equal(QUIET_ZONE, 4));

for (const [name, enc] of [['qrSvg', (p) => qrSvg(p)], ['card encode', (p) => encode(p, 'QR code')]]) {
  test(`${name}: the viewBox is a QR symbol plus 4 modules a side`, () => {
    for (const p of PAYLOADS) {
      const s = symbolOf(width(enc(p)));
      assert.ok(s >= 21 && (s - 17) % 4 === 0, `${JSON.stringify(p.slice(0, 20))}: symbol width ${s} is not 17 + 4v`);
    }
  });
}
