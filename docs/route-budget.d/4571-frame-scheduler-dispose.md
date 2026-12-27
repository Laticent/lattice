studio: +120
playground: +120
A live preview now leaves no timer behind when it unmounts: the frame scheduler's `dispose()` also clears the watchdog of a render still in flight, and ignores that render if it settles later. A render started before an unmount also stops writing, in the live preview and in the Playground.
The scheduler is shared by every route that draws a live preview, so each carries it. CI measured +48 (studio) and +47 (playground) for `dispose()` alone. Each route then gained an unmount check of about 30 B, so both figures here are ceilings, not measurements. Nothing to give back: the old `cancel()` stays, because a deck swap must keep the watchdog.
