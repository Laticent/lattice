studio: +80

The Studio shell (`StudioShell.tsx`, in the Studio's startup bundle) now holds the focused slide while `source` trails the editor, so a phone edit never draws the old deck at the new slide number. It is a ref, a layout effect and a comparison against the editor's pending emissions. CI measured +80 at `871a4d5`.
