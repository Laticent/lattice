---
marp: true
palette: indaco
pagination: true
header: "Lattice · Media that opts out of clicks"
---

<!-- @meta{layout=title} -->

# A picture that ignores the pointer still exports sharp.

`PDF export · pointer-events`

An image or SVG with `pointer-events: none` is placed as itself, not left in the page photo.

---

<style>
.pe-row { display: flex; gap: 32px; padding-top: 24px; }
.pe-card { position: relative; flex: 1; height: 380px; border-radius: 18px; overflow: hidden; background: var(--bg-alt); border: 1px solid var(--border); }
.pe-card img { position: absolute; left: 24px; top: 24px; right: 24px; width: calc(100% - 48px); height: 260px; object-fit: cover; border-radius: 12px; pointer-events: none; }
.pe-card svg { position: absolute; left: 24px; top: 24px; width: calc(100% - 48px); height: 260px; pointer-events: none; }
.pe-card .pe-cap { position: absolute; left: 24px; right: 24px; bottom: 24px; font-size: var(--fs-body); color: var(--text-secondary); }
</style>

## Media on a card, with clicks switched off

<div class="pe-row">
<div class="pe-card"><img src="sample:photo-wide.jpg" alt="A wide sample photograph"><span class="pe-cap">A photo with <code>pointer-events: none</code></span></div>
<div class="pe-card"><svg viewBox="0 0 400 260" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Three steps joined by arrows"><rect x="10" y="95" width="100" height="70" rx="10" fill="var(--bg)" stroke="var(--accent)" stroke-width="3"/><rect x="150" y="95" width="100" height="70" rx="10" fill="var(--bg)" stroke="var(--accent)" stroke-width="3"/><rect x="290" y="95" width="100" height="70" rx="10" fill="var(--bg)" stroke="var(--accent)" stroke-width="3"/><path d="M110 130 H150 M250 130 H290" stroke="var(--text-secondary)" stroke-width="4"/><text x="60" y="137" text-anchor="middle" font-size="20" fill="var(--text-heading)">Draft</text><text x="200" y="137" text-anchor="middle" font-size="20" fill="var(--text-heading)">Review</text><text x="340" y="137" text-anchor="middle" font-size="20" fill="var(--text-heading)">Ship</text></svg><span class="pe-cap">A diagram with <code>pointer-events: none</code></span></div>
</div>
