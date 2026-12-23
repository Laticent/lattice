---
---

Motion fixes the UI kit inbox test found. In the UI kit:
- a transition that names no curve now runs on `--ease-out`, and chevrons and the switch thumb turn on `ease-in-out`;
- a new `lx-press` class gives a control press feedback (it shrinks to 0.97 while held);
- `CommandDialog`, the site search, now appears and leaves at once, and any dialog can opt into this with `still`.

In the design kit, `web-motion` no longer points outside readers at Lattice's files. A new rule says to keep a closing view in the page until its exit ends.
