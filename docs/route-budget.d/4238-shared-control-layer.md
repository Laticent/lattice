studio: +250
playground: +300
home: +150
components: +150
getting-started: +150
The shared control layer (lib/ui/, #4238): ui/button and ui/dropdown-menu read the layer's tokens for the ring, shadow, opacity and derived colors (`ring-(color:--ctl-ring)` and the like, longer class strings than the Tailwind scale they replace), and the Studio's two edit bars import the new ui/toolbar. Measured locally against origin/main: studio +166, playground +212, home, components and getting-started +105 each (gzip), with a little headroom for main moving.
Given back first: the button's sizes went back to Tailwind spacing steps (`h-9`, `gap-2`), which now read the layer's unit through `--spacing`, so the token classes cost 166 bytes on the studio route instead of 1,056 and getting-started's HTML is back under its ceiling.
