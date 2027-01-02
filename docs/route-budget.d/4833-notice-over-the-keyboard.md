studio: +1083
playground: +1083
home: +312
components: +312
getting-started: +312

Two changes to the notices, in the toaster (`ui/sonner.tsx`, `ui/toast-reach.ts`) and the shared panel (`ui/persistent-surface.tsx`), which load at the start.
A phone held sideways with the keyboard up gets a narrow notice at the free end of the strip above the keys, Undo first when several are
up, its button on top where a touch reaches it, and what is open under it makes room; it stays put until the press that ends the typing is over (#4833). A panel that stays mounted (Add slide, Share, Settings) no longer claims `aria-modal`, which made
Safari hide the notices from VoiceOver; it keeps the page behind out itself, and the notices region holds an empty box from the start (#4814).
Measured by CI on 57efb565a: studio and playground +1083 B, home, components and getting-started +312 B.
