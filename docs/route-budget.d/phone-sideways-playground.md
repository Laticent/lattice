studio: +75
playground: +83
home: +72
components: +72
getting-started: +72

A phone held sideways gets the slide at the screen's full height in the Playground, and every side panel keeps the strip
beside the camera cutout clear (#4762). The bytes are the panels' reserved strips (`panel.tsx`), which every route with a
panel carries, one line in `toast-lift.ts`, and the Playground's one-pane query. Measured by CI's route budget against main
0b181f13b at 4bffb5cdf.
