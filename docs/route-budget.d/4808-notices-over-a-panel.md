studio: +330
playground: +330
home: +330
components: +330
getting-started: +330
A panel that stays mounted (Add slide, Share, Settings) no longer claims `aria-modal`, which made Safari hide the page's notices from VoiceOver. It keeps the page behind out itself instead, also what the page mounts while the panel is open (a turned phone), and leaves a full-screen view that opens over it (Present) usable. The code is in the shared panel (docs/src/components/ui/persistent-surface.tsx), whose chunk every page loads.
The notices region also holds an empty box from the start (docs/src/components/ui/sonner.tsx).
