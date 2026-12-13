---
"@laticent/lastra": minor
---

The Studio's Library has one rule for a JPEG that arrives without your own choice of format: a picture imported from the web, a photo added in the chat, and the Add-photos dialog's JPEG choice. The JPEG is saved at the photo's own quality, never above 90, instead of re-saved at 88 (the chat and the JPEG choice), or kept at whatever quality it came in (a web import). At its own size, an upright photo keeps its original bytes, with the metadata cut out, whenever they are smaller than the re-save, so a photo is never made bigger. "Keep original" in the dialog still keeps the file as it is. The Library no longer takes GIFs: it names the file and suggests a PNG, or an MP4 video for a moving one. GIFs already in a Library or a backup are kept. `@laticent/lastra` adds `jpegQuality(bytes)`, which reads the quality a JPEG was saved at from its quantization table.
