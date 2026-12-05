---
"@laticent/lattice": patch
---

Lattice's bundled code formatters, syntax highlighter, font subsetter, HTML sanitizer and rendering browser move to their latest minor and patch releases.

The December routine dependency groups (#3376 for the repository root, #3735 for the docs site), landed by hand because Dependabot's own lockfiles could not install. Highlighting comes from highlight.js 11.12, code formatting from prettier 3.10 (with its PHP and Java plugins and sql-formatter 15.10), font subsetting from subset-font 2.10 and fontverter 2.1, sanitizing from DOMPurify 3.5, and rendering from puppeteer 25.19 (Chrome 158). Seven updates in those groups wait for their own change: mediabunny 1.66 handles the AAC encoder's start-up delay differently, so exported video narration would land 20 ms late; React 19.3 adds 8.4 to 8.7 KB of eager JavaScript to every docs-site route, and takes the playground and getting-started pages past their size ceilings; react-resizable-panels 4.27 adds 6.7 KB more to the Studio and the playground; trystero 0.27 rewrites the transport API live collaboration is built on, QuickJS 0.32 starts its WebAssembly asynchronously where the math sandbox needs it synchronous, @tabler/icons 3.53 redraws the calendar icon (a font rebuild), and Biome 2.6 adds lint rules that report about fifty existing sites.
