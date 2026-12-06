---
---

A long settings list in the Studio no longer jumps under the pointer when you scroll to its end. Its scroll arrows used to sit in the list's flow, and the list is laid out from its bottom edge, so the down arrow vanishing the frame after a scroll moved every row 24px, and a click aimed at a row could land on the one above it and choose nothing. The arrows now sit over the list's top and bottom edges (`docs/src/components/ui/select.tsx`), so their coming and going moves no row.
