---
status: shipped
summary: >
  A function plot's formula could carry JavaScript as well as math, and that code ran in whatever page drew the plot.
  PR #4052 (merged 2026-12-11) holds every formula to a math-only grammar before the plotting library sees it, in the
  one hydrate every surface runs. A formula outside the grammar now shows an error on the slide. We found the gap in
  our own review while putting the Studio under a strict content security policy; nobody reported it to us. The fix
  was confirmed live on lattice.style on 2026-12-13. This note leaves out any working example on purpose.
---

# Function-plot formulas: math only

## What was wrong

A ` ```functionplot ` fence draws a chart of one or more formulas, such as `sin(x)` or `x^2 - 1`. The plugin hands
each formula to the function-plot library, which compiles it into a JavaScript function so it can evaluate it at
every point on the curve.

Until 2026-12-11 the plugin passed each formula to the library unchecked. The library's evaluators expect math, but
they do not refuse everything else, so a formula could hold JavaScript as well as math. That code ran with the rights
of the page that drew the plot.

## Who was exposed

Anyone who opened a deck written by someone else. Your own decks put you at no risk you had not already taken. The
pages that drew plots in the page itself:

- the Studio's export, Read and Print frames (they shared the Studio's origin, so code there could read what the
  Studio stores in the browser);
- the Playground;
- the command line's export page.

The Studio's live preview drew plots in a sandboxed frame, which limited what code there could reach.

## The fix

`lib/plugins/function-plot/function-plot.hydrate.js` checks every formula before the library sees it. Every surface
runs this one file, so one check covers them all. A formula may use only:

- numbers and operators;
- the plot's variables (`x`, `y`, `t`, `theta`, `r`, `n`);
- the deck's own numeric `scope` names;
- the math functions and constants the evaluators define (the functions and constants of JavaScript's `Math`, but
  not `random`, `clz32` or `imul`; plus `ln`, `fmod`, `mod`, `nthRoot` and `factorial`).

The check refuses an assigning `=`, `;`, a `.` outside a number, brackets, braces, quotes and `$`. It also refuses
any name that every object or function already has. A refused formula shows `functionplot error` on the slide, the
same way a config the library rejects does.

Every formula in the docs, examples and galleries still draws. A CLI export of the function-plot demo deck, as a PDF
and as a player, is byte for byte the same with and without the check. `test/unit/plugins/function-plot-formula.test.js` checks both sides: the formula shapes we document
still draw, and thirteen shapes outside the grammar (nine formulas and four `scope` entries) are refused before they
reach the library.

## A second layer

The Studio now runs under the site's strict content security policy (PR #4042, `2026-12-11-studio-csp.md`). The
frames that draw plots in the page load a capture shell with a narrow policy of its own: scripts from the site only,
no inline script, nothing beyond the site, `data:` and `blob:`. That shell still lets the library compile formulas,
because drawing a plot needs it, so the grammar is the gate and the policy limits what anything that slipped past it
could reach.

## What you need to do

Nothing, on lattice.style. On 2026-12-13 the site served the fixed code, checked in the Studio's chunks and in the
runtimes the in-page surfaces load. The command line gets the fix in its next release; no release includes it yet
(the last is v1.0.0, from 2026-08-09). Until it ships, export only decks you trust with the command line, or run it
from a checkout of `main`. A deck whose formula used a name outside the
grammar now shows an error instead of a plot. No deck in this repository does.

## How we found it

The Studio CSP work (slice C of the storage-vault plan, #3581) listed every place the Studio turns a string into
code. function-plot was on the list, and reading how its formulas arrived showed nothing held them to math. The fix
was split out of that work into its own PR so it could ship first.
