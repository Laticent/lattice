---
---

Behind the testers' Google Drive flag, a photo or video you add to the Library on one computer now shows up in the Library on your others, and one over 5 MB shows a small preview and downloads only when you open it, play it or a deck uses it.

Each record (name, scope, size, description) is written to the vault as `.lattice/media/<id>.json`, which sync carries; another device checks every field as a backup restore does and lists the photo, unless another photo there already holds its name. `docs/src/lib/drive-sync/README.md` §Photos and videos on other devices. A photo deleted on one computer stays on the others for now.
