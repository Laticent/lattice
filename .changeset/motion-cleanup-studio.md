---
"@laticent/lattice": patch
---

Studio motion follows the UI motion contract. Model-download, voice and photo-size bars slide on a transform instead of animating their width. The print preview's slide frames move at once instead of resizing a live frame each tick. Present's first-run tip fades out in 240 ms on an ease-out, faster than its 300 ms fade-in, instead of 500 ms on an ease-in. The caption crawl moves on the shared curve in 300 ms. Under Reduce Motion, a chat change card still fades in; only its slide is dropped. The Stage window now carries the site's motion curves, so its caption motion matches the Studio's.
