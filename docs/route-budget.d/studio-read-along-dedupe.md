studio: +1464
playground: +316
read-along-core now imports the Segno reader, Cadenza, Ordito and the engine `.mjs` modules the Studio
already loads, instead of carrying a second copy of each (tools/build-read-along-core.js). The idle
warm-up path gives back 43.9 KB gz (read-along-core 148.8 KB gz -> 96.7 KB gz). Startup pays for the one
shared copy: the Segno reader and video-providers now keep the exports read-along-core uses (+1.5 KB raw),
and Rolldown splits two small shared modules (meta-comment, heading-split-core) into startup chunks of
their own. Measured on main 110c527 with `check-route-budget.mjs --measure`, same machine, before and after.
