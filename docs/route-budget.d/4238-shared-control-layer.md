studio: +1200
playground: +300
home: +150
components: +150
getting-started: +150
The shared control layer (lib/ui/, #4238): ui/button and ui/dropdown-menu read the layer's tokens for the ring, shadow, opacity and derived colors (`ring-(color:--ctl-ring)` and the like, longer class strings than the Tailwind scale they replace), and the Studio's two edit bars import the new ui/toolbar. CI measures studio +1040 (gzip; a local build against origin/main read +166): most of it is the chunk graph moving, not new code. The new ui/toolbar import split dropdown-menu out of the pill-tabs chunk (+6724 / -6154), with toolbar +234 and chevron-down +161. Locally playground +212, home, components and getting-started +105 each; the numbers carry a little headroom for main moving.
Given back first: the button's sizes went back to Tailwind spacing steps (`h-9`, `gap-2`), which now read the layer's unit through `--spacing`: that put getting-started's HTML back under its ceiling and shortened the button's own class strings on every route.
