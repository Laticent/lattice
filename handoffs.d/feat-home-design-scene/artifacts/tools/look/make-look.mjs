// Build a before/after look page (index.html) from a JSON spec.
// usage: node make-look.mjs <spec.json> <out-dir>
// The spec: { title, search, heading, lede: [..], pick, legend?: {a, b}, sections: [{ heading, note?, pairs: [{ label, a, b, single? }] }], foot: [..] }
// `a` and `b` are PNG paths relative to <out-dir>; they are shown at half their pixel size (2x captures).
import fs from 'node:fs';
import path from 'node:path';

const [specPath, outDir] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Inline marks in copy: `code` only.
const rich = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
function size(rel) {
	const buf = fs.readFileSync(path.join(outDir, rel));
	if (buf.toString('ascii', 1, 4) !== 'PNG') throw new Error(`${rel}: not a PNG`);
	return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
const scale = spec.scale ?? 2;
function shot(rel, cap, tone, alt = cap) {
	const { w, h } = size(rel);
	const cw = Math.round(w / scale);
	const ch = Math.round(h / scale);
	return { cw, html: `<figure class="shot ${tone}"><figcaption>${esc(cap)}</figcaption><img src="${esc(rel)}" width="${cw}" height="${ch}" alt="${esc(alt)}"></figure>` };
}
const la = spec.legend?.a ?? 'Today';
const lb = spec.legend?.b ?? 'New';
let body = '';
for (const sec of spec.sections) {
	body += `<section><h2>${rich(sec.heading)}</h2>`;
	if (sec.note) body += `<p class="note">${rich(sec.note)}</p>`;
	for (const p of sec.pairs) {
		if (p.single) {
			const s = shot(p.single, p.cap ?? p.label, 'one');
			body += `<div class="pair one" style="--w:${s.cw}px"><h3>${rich(p.label)}</h3>${s.html}</div>`;
			continue;
		}
		const a = shot(p.a, la, 'a', `${la}: ${p.label}`);
		const b = shot(p.b, lb, 'b', `${lb}: ${p.label}`);
		body += `<div class="pair" style="--w:${Math.max(a.cw, b.cw)}px"><h3>${rich(p.label)}</h3><div class="two">${a.html}${b.html}</div></div>`;
	}
	body += '</section>';
}
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(spec.title)}</title>
<meta name="claude:search" content="${esc(spec.search)}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<style>
/* Layout: one column of sections; each pair sits side by side only when both pictures fit at full size. */
:root {
	--bg: #eceff3;
	--surface: #ffffff;
	--ink: #131820;
	--muted: #566070;
	--line: #d3d9e1;
	--accent: #1c5bb8;
	--font-body: "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif;
	--font-mono: "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace;
	color-scheme: light;
}
@media (prefers-color-scheme: dark) {
	:root:not([data-theme="light"]) {
		--bg: #0f1217;
		--surface: #171b22;
		--ink: #e7ebf1;
		--muted: #98a3b3;
		--line: #2a313c;
		--accent: #86b4ff;
		color-scheme: dark;
	}
}
:root[data-theme="dark"] {
	--bg: #0f1217;
	--surface: #171b22;
	--ink: #e7ebf1;
	--muted: #98a3b3;
	--line: #2a313c;
	--accent: #86b4ff;
	color-scheme: dark;
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body {
	background: var(--bg);
	color: var(--ink);
	font: 400 16px/1.55 var(--font-body);
	padding: 32px 20px 64px;
}
main { max-width: 1680px; margin-inline: auto; display: grid; gap: 40px; }
header { display: grid; gap: 12px; max-width: 68ch; }
h1 { font-size: 28px; line-height: 1.2; font-weight: 600; margin: 0; text-wrap: balance; }
h2 { font-size: 20px; line-height: 1.3; font-weight: 600; margin: 0; text-wrap: balance; }
h3 { font: 500 13px/1.4 var(--font-mono); letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted); margin: 0; }
p { margin: 0; }
code { font: 400 0.92em var(--font-mono); }
.pick { border-left: 3px solid var(--accent); padding: 2px 0 2px 14px; font-weight: 500; }
.note, .foot p { color: var(--muted); max-width: 68ch; }
section { display: grid; gap: 20px; border-top: 1px solid var(--line); padding-top: 24px; }
.pair { display: grid; gap: 10px; }
.two { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--w)), 1fr)); align-items: start; }
.shot { margin: 0; display: grid; gap: 6px; justify-items: start; min-width: 0; }
.shot figcaption { font: 500 12px/1.4 var(--font-mono); letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
.shot.b figcaption { color: var(--accent); }
.shot img { display: block; max-width: 100%; height: auto; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); }
.foot { display: grid; gap: 8px; border-top: 1px solid var(--line); padding-top: 24px; }
</style>
</head>
<body>
<main>
<header>
<h1>${rich(spec.heading)}</h1>
${spec.lede.map((t) => `<p>${rich(t)}</p>`).join('\n')}
${spec.pick ? `<p class="pick">${rich(spec.pick)}</p>` : ''}
</header>
${body}
${spec.foot?.length ? `<div class="foot">${spec.foot.map((t) => `<p>${rich(t)}</p>`).join('')}</div>` : ''}
</main>
</body>
</html>
`;
fs.writeFileSync(path.join(outDir, 'index.html'), html);
console.log('wrote', path.join(outDir, 'index.html'), html.length, 'chars');
