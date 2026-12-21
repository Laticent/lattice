---
"@laticent/lattice": patch
---

On a slow or busy device, the Studio's saves now reach storage much sooner after you stop typing. Each pause in typing queued a full save, and the saves ran one after another, so storage, your other tabs and Drive could trail the editor by half a minute after a single typed line. Now a save that has not started yet takes your newest text, and a tab no longer saves back text it only received from another tab. Nothing you typed was ever lost; it just landed late.
