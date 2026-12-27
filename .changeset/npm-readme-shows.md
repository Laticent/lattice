---
"@laticent/feybon": patch
---

The package page on npmjs.com now shows Feybon's README, with its logo and links working.

npm publish reads the manifest a second time after the pack lifecycle, and the postpack step had already removed the README it staged, so 1.0.0-rc.1 went out with an empty `readme`. The postpack now keeps the README, and the README's images and links are absolute URLs, since relative ones resolve against npmjs.com.
