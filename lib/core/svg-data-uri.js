/** An SVG's markup out of a `data:image/svg+xml` address, or null. Runs in Node and in a page. */
function svgFromDataUri(url) {
  // Any media-type parameters are allowed (`;charset=utf-8`, which the Studio's asset inliner writes).
  const m = /^data:image\/svg\+xml((?:;[^,;]*)*),(.*)$/is.exec(url || '');
  if (!m) return null;
  const base64 = /;base64$/i.test(m[1]);
  try {
    // atob + TextDecoder, not Buffer: the live preview runs this in a browser.
    return base64 ? new TextDecoder().decode(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))) : decodeURIComponent(m[2]);
  } catch {
    return null;
  }
}

module.exports = { svgFromDataUri };
