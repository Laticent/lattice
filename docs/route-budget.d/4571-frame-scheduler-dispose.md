studio: +48
playground: +120
A live preview now leaves no timer behind when it unmounts: the frame scheduler's `dispose()` also clears the watchdog of a render still in flight, and ignores that render if it settles later. The Playground's render also stops writing once the Playground has unmounted.
The scheduler is shared by every route that draws a live preview, so each carries it. The studio and playground figures are measured (+48 and +47 on the first commit). The playground figure leaves room for the second commit's unmount check, about 30 B; it is a ceiling, not a measurement. Nothing to give back: the old `cancel()` stays, because a deck swap must keep the watchdog.
