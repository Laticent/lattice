studio: +66
playground: +54
home: +54
components: +54
getting-started: +54

The motion kit gaps (#4499): `DialogContent` and `DialogOverlay` take `still` (the site search appears at once,
engineering/motion.md rule 4), and the dialog box's classes split into frame and motion so a still box drops only the
motion (+54 B on every route that loads the shared kit chunk). The Studio also carries `ease-in-out` on the chevrons
and switch thumb that turn or slide on screen (rule 1, +12 B more there). Measured by CI's route-budget check on
5756581fb against main: eagerJsGz only.
