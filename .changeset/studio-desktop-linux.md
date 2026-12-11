---
---

Lattice Studio now runs as a Linux desktop app (preview). `desktop/` packages the same Studio as the website in a Tauri 2 window on WebKitGTK, as a `.deb` and an AppImage, running from the bundled build. Every export (PDF, PowerPoint, Markdown, `.lattice`, zips) saves through the system's own save dialog. The window never leaves the Studio: links to other sites open in your default browser, and right-click shows only cut, copy, paste, select all and spelling. Connecting OpenRouter opens its sign-in page in a separate window that closes itself once you approve, and the Studio says whether it connected. Build steps are in `desktop/README.md`; why the app is shaped this way is in `engineering/decisions/2026-09-24-lattice-studio-desktop.md`.
