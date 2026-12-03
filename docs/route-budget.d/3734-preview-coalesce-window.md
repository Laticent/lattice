studio: +19
playground: +19
home: +19

The live preview's render loop (`docs/src/lib/frame-scheduler.ts`, shared by every route with a live preview) now
records when a heavy render settled and waits only the rest of its 120 ms coalesce window, so the Studio's first
Next press after startup no longer waits the whole window behind the startup's own full frame write (desktop:
177 -> 94 ms, #3644). One timestamp and one subtraction; there is no smaller form of the check.
