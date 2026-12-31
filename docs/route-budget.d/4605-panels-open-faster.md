studio: +1500
playground: +660
home: +610
components: +600
getting-started: +600

Opening a panel freezes the page for less time (engineering/decisions/2026-12-27-studio-open-freezes.md). Measured against
main eb7ae43dc: studio +1467, playground +629, home +577, components and getting-started +566; the few bytes over allow for
main moving. Two shared parts carry it on every route: a closed `Select` that nobody touched mounts no rows (`select`,
+310), and the toaster keeps its own lift instead of writing it on `<html>` (`toast-reach`, in the `keep-mounted` chunk,
+317). The Studio adds the open gates and the transitions (+629) and the preview's first draw in a task of its own (+170).
Given back first: `touch-overlay` lost 82, and the deck-wide work of Present stayed in its own chunk.
