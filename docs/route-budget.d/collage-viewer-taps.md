The collage photo viewer leaves a tap's tiny move alone, so iOS Safari still sends the click (`lib/core/tap-wobble.mjs`, the
engine's copy of `ui/tap-wobble.ts`; a test holds the two together). The Studio and the Playground load the viewer at
start, so both pay for the rule. Measured by CI's route budget on 56f6006ef0 against `main`: video-overlay +48 gzip
bytes. Every other route +0.
studio: +48
playground: +48
