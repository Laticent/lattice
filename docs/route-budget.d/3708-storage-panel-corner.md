studio: +12
playground: +12
home: +12
getting-started: +12

The storage diagnostics panel now rests top-left (`corner="top-left"` in `StorageOverlay.tsx`), as the
viewport readout does: its rows open on hover, and resting bottom-left grew the panel upward and lifted
the hovered row out from under the pointer (F10, PR #3708). The prop string is the 12 gzip bytes, in
the eager `SiteDiagnostics` chunk. Nothing to give back: it is one attribute.
