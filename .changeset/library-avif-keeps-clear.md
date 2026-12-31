---
"@laticent/feybon": patch
---

An AVIF picture with a clear background keeps it when you add it to the Library.

It was stored as a JPEG, which painted the background white. It is now stored as a WebP, or as a PNG in a browser that cannot write WebP. One with no clear part is still stored as a JPEG.
