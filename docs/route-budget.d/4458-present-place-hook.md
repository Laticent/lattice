studio: +1
Present's place lifecycle moved out of PresentOverlay.tsx into its own hook (#4458) with no change in behavior.
PresentOverlay stays lazy, so its code is not in the eager set; the one gzip byte is in StudioIsland's
compressed output, which shifts by a byte when a lazy chunk's module graph changes.
