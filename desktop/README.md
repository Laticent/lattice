# Lattice Studio — desktop

The Studio from the docs site, in a native window. This folder holds only the Tauri
shell. The Studio itself is `docs/`, built once and served from `docs/dist`, so the
website, the installed PWA and this app run the same code.

Why it is shaped this way, and what comes next:
`engineering/decisions/2026-09-24-lattice-studio-desktop.md`.

## Build and run (Linux)

You need Rust (stable) and the WebKitGTK development packages:

```sh
sudo apt-get install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libsoup-3.0-dev
```

Then, from the repo root:

```sh
npm --prefix docs run build          # the Studio → docs/dist (build:e2e is faster for iteration)
npm --prefix desktop install
npm --prefix desktop run build:deb   # → desktop/src-tauri/target/release/bundle/deb/*.deb
npm --prefix desktop run build:run   # or just the binary, no package
```

For live reload, start the docs dev server (`npm --prefix docs run dev`), then run
`npm --prefix desktop run dev`. The window then loads `http://localhost:4321/studio/`.

## Where things live

| Path | What |
|---|---|
| `src-tauri/src/lib.rs` | The Rust half of every seam, one command each (today: `save_file`, `sign_in`), plus the main window's navigation policy and the trim of the engine's right-click menu |
| `docs/src/lib/platform.js` | The JavaScript half. Studio code calls this, never Tauri directly. A seam that only a click reaches gets a sibling module that loads on demand (`docs/src/lib/sign-in.js`) |
| `src-tauri/tauri.conf.json` | Window, bundle and identity (`com.laticent.studio`) |
| `src-tauri/icons/` | Generated from `docs/public/icons/icon-512.png` (`npm run icons`) |

## The one rule

Everything inside the window is the Studio's own UI. Add Rust only for a job a web page
cannot do, and add its JavaScript half to `docs/src/lib/platform.js` in the same change.

The engine (WebKitGTK) shows itself only where an outside website needs it:
OpenRouter's sign-in, in its own window. A video poster opens the video's page in the
default browser, because YouTube and Vimeo players refuse to play inside the app
(`playsEmbeddedVideo` in `docs/src/playground/video-overlay.js`). The main window never navigates away from the
Studio, and the engine's right-click menu keeps only the editing actions. WebKitGTK binds no
browser shortcuts of its own, so the Studio's Ctrl+F and Ctrl+P are the only ones.
