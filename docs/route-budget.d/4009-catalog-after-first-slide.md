studio: +16
The component catalog's fetch waits for the first slide (#4009): the Studio island chains it on `firstSlideShown`, which cuts a Fast 4G first visit's first paint from a median of 7153 ms to 6650 ms. That costs at most 16 gzip bytes of startup JavaScript.
Given back first: one chain serves the first attempt and the retries, with no branch for the first attempt.
