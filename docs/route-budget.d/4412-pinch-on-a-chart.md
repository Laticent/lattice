studio: +147

The Studio's slide zoom (`preview-zoom.ts`) now counts every finger inside the slide surface
instead of only the fingers on one element, so a pinch with one finger on a chart zooms instead
of doing nothing or turning the slide. It also binds every gesture on a second element when a
surface names one (`alsoOwns`: Present's slide card, which carries the chart's hit-surface), and
closes a stale gesture when a press arrives with nothing else down. The added logic is the finger
filter, the second binding with its dispose, and the reset: 147 gzip bytes in the eager
`_astro/preview-zoom` chunk, measured by CI's `check-route-budget` on `15be57f`. It cannot be
lazy: it is the input layer of the preview.
