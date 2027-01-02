---
group: Test & verify
---
Measure how much memory a page takes in WebKit, Chromium or Firefox with no inspector attached: the peak and what stays, per step. Use it for any memory claim, WebKit's above all, where Playwright's inspector invents growth. `tools/browser-memory/studio-steps.js` holds the Studio's steps: `npm run browser-memory -- https://localhost:4430/studio/ tools/browser-memory/studio-steps.js ready,pdf,warn`. Linux only. To name what holds the memory, use `npm run torture`.
