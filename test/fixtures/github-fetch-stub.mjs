// Test-only preload (`node --import`): answers GitHub REST reads from the JSON in GITHUB_STUB, so a CLI that reads
// GitHub runs on its code alone (HARD RULE #32). GITHUB_STUB maps a path prefix after `/repos/<owner>/<repo>/` to a
// response body; an unmatched path, or `"<prefix>": null`, answers 500. Never loaded outside a test.
const routes = JSON.parse(process.env.GITHUB_STUB || '{}');
globalThis.fetch = async (url) => {
  const path = String(url).replace(/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+\//, '');
  const key = Object.keys(routes).filter((k) => path.startsWith(k)).sort((a, b) => b.length - a.length)[0];
  const body = key === undefined ? null : routes[key];
  const ok = body !== null;
  return { ok, status: ok ? 200 : 500, json: async () => body, text: async () => JSON.stringify(body), headers: new Map() };
};
