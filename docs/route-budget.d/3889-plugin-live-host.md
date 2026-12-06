studio: +380

The Studio's preview now runs each plugin's live host through the plugin contract (#3666 S7): `lib/frame-hosts.ts` reads
the generated live-host table and drives every host, and the anima plugin's live entry carries the load gate DeckPreview
used to hold, plus a fence on a load pending at dispose and per-host fault containment. The anima gate's own chunk
(-8,061 bytes gzip) and DeckPreview (-575) give back almost all of the shared frame-scheduler chunk's growth (+9,013).
Given back first, and measured worse: loading the undrawn-fence selector lazily with the sanitizer split `drawn-probe`
into its own chunk (+602 in all). Measured by CI's own check-route-budget on 13bbeca, and locally against `main`
92a3bf3.
