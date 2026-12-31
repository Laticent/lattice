studio: +1001
playground: +999
home: +330
components: +330
getting-started: +330

Two changes to the notices, in the toaster (`ui/sonner.tsx`, `ui/toast-reach.ts`) and the shared panel (`ui/persistent-surface.tsx`), which load at the start.
A phone held sideways with the keyboard up gets a narrow notice at the free end of the strip above the keys, Undo first when several are
up, and what is open under it makes room (#4833). A panel that stays mounted (Add slide, Share, Settings) no longer claims `aria-modal`, which made
Safari hide the notices from VoiceOver; it keeps the page behind out itself, and the notices region holds an empty box from the start (#4814).
Measured by CI on 3e88426aa: studio +1001 B, playground +999 B, no other route over its free bytes.
