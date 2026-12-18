studio: +37

The one section rule, `lib/core/section-boundary.mjs` `opensSection`, now ships in the Studio's eager JS (it lands in the
`slide-hidden` chunk, +58 gzip bytes) because Present's rail and the Lente outline call it instead of each keeping its own
light-excluding check (`deck-outline` gives 25 back). One function deciding every section boundary is the point of #4316
(HARD RULE #1), so the bytes are not given back by inlining the check again. Measured by CI's route budget on `edeb30f`.
