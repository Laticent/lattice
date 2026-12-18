studio: +812

The ☰ menu's rows (`StudioMenuBody.tsx`) ship with the Studio instead of loading on the first hover, focus
or press of ☰. On a cold first visit to the iPad Pro 13-inch simulator, the lazy rows queued behind the
Studio's startup and a tap showed nothing for 15.7 s in one harness run on #4169, and no menu came within 30 s in another. Now a tap opens
the menu with nothing to fetch. Owner's pick, 2026-12-14 (command center, relayed by the Flake Desk): "A: ship
it with Studio". Measured locally with the gate's own `measure()` on two `build:e2e` builds of this branch's
base (`84e10e8`), before and after: 623,217 B to 624,029 B.
