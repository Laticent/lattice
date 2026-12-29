studio: +38
playground: +27

The toaster passes its text direction to Sonner from the page's `dir` attribute (+27, in the shared panel chunk). Without it
Sonner calls `getComputedStyle` on every render, which cost 0.1 to 0.25 s of layout inside a phone's Studio startup. The Studio
also hands Compose the saved theme's CSS, one prop (+11), so a pill a theme styles looks the same in the text as on the slide.
Measured by CI's route budget at ebd9ee3. The 9 KB of pill rules load with Compose, not at startup.
