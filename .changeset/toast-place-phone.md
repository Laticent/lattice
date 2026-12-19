---
"@laticent/lattice": patch
---

Toasts in the Studio and the Playground now sit bottom-right on desktop and tablet, as in VS Code, and bottom-center on a phone; before, a phone's toasts sat at the top. A toast stays clear of the controls under it. It rises above the slide strip, the New slide button (including the one floating over a phone's editor), the Playground's Prev/Next bar on a phone, and the phone's keyboard while you type. It now fades in and out where it stands, instead of sliding up through the New slide button. A toast never moves to the top: an open sheet such as Share makes room under it instead, so the sheet's rows and buttons end above the toast. This includes Share's error after a failed export, which used to appear at the top. The jump-to-top and jump-to-bottom buttons step clear of a toast, including one that arrives while they are up.
