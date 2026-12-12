# Lattice Studio — desktop

The Studio from the docs site, in a native window. This folder holds only the Tauri
shell. The Studio itself is `docs/`, built once and served from `docs/dist`, so the
website, the installed PWA and this app run the same code.

Why it is shaped this way, and what comes next:
`engineering/decisions/2026-09-24-lattice-studio-desktop.md`.

## Build and run

Every `tauri build` first rebuilds the Studio from this checkout (`scripts/frontend.mjs`,
Tauri's `beforeBuildCommand`): the engine bundles, then the docs site into `docs/dist`. A
stale `docs/dist` can never ship. It takes a few minutes, so for a quick loop use live
reload (below). `npm run build:run` builds the binary without an installer.

Each OS builds only its own installers; Tauri does not cross-compile them.

| OS | Needs | Command, from `desktop/` | Writes, under `src-tauri/target/` |
|---|---|---|---|
| Linux | Rust, `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libsoup-3.0-dev xdg-utils` (the AppImage bundles `xdg-open`) | `npm run build:linux` | `release/bundle/{deb,rpm,appimage}/` |
| Windows | Rust (MSVC), WebView2 (in Windows 10 and 11) | `npm run build:windows` | `release/bundle/{nsis,msi}/` |
| macOS | Rust with both Apple targets (`rustup target add aarch64-apple-darwin x86_64-apple-darwin`) | `npm run build:mac` | `universal-apple-darwin/release/bundle/{macos,dmg}/` |

Every OS also needs what the Studio build needs: Node, `npm ci` at the repo root, in `docs/`
and in `desktop/`, and Chrome (the docs build bakes slide images; set `CHROME_PATH` if it is
not found). That build passes on Linux and macOS. **On Windows it fails today** (an npm script
sets a variable POSIX-style, and a bake step cannot load a CommonJS kernel), so
`npm run build:windows` stops before Rust: see
`followups.d/4024-p2-docs-build-fails-on-windows.md`. Until that lands, build the Studio with
Git Bash as npm's shell (`npm_config_script_shell=<path to bash.exe>`), add its policy with
`node docs/scripts/csp.mjs`, then run
`npx tauri build --bundles nsis,msi --config '{"build":{"beforeBuildCommand":""}}'`: that is how
the Windows runner built the installers. `npm run build:deb` builds only the
`.deb`. `npm run build:windows:cross` builds the Windows NSIS installer from Linux with
`cargo-xwin` (`pip install cargo-xwin`, plus `nsis`, `lld` and `clang`; the MSI needs WiX,
which runs only on Windows).

For live reload, start the docs dev server (`npm --prefix docs run dev`), then run
`npm run dev`. The window then loads `http://localhost:4321/studio/`.

### The installers

| OS | File | For |
|---|---|---|
| Linux | `.deb` | Debian, Ubuntu, Mint, Pop!_OS |
| Linux | `.rpm` | Fedora, RHEL, openSUSE |
| Linux | `.AppImage` | Any distro, no install. The one Linux build Tauri's updater can replace (D2) |
| Windows | NSIS `.exe` | People: installs for the current user, no admin prompt |
| Windows | `.msi` | IT departments that deploy with policy: installs for every user |
| macOS | universal `.dmg` | Apple silicon and Intel in one file |

### The version

The release tag sets it: `lattice-studio-desktop-v1.2.3` ships 1.2.3. The release workflow
runs `npm run version:from-tag -- <tag>` (or reads `GITHUB_REF_NAME`), which writes the version
into `desktop/package.json`; `tauri.conf.json` reads it from there. The script refuses a tag
the installers cannot take before the build starts: anything but X.Y.Z (no `-beta`, no `-4`:
semver, the MSI and macOS each read a pre-release part differently), or major and minor above
255, or patch above 65535 (the MSI's limits). `--check <tag>`
exits 1 unless the app is already at that version. Between releases, `main` stays at 0.1.0.

## Where things live

| Path | What |
|---|---|
| `src-tauri/src/lib.rs` | The Rust half of every seam, one command each (today: `save_file`, `sign_in`), plus the main window's navigation policy and the trim of the engine's right-click menu |
| `docs/src/lib/platform.js` | The JavaScript half. Studio code calls this, never Tauri directly. A seam that only a click reaches gets a sibling module that loads on demand (`docs/src/lib/sign-in.js`) |
| `src-tauri/tauri.conf.json` | Window, installers and identity (`com.laticent.studio`) |
| `scripts/frontend.mjs` · `scripts/version.mjs` | The Studio build before every app build · the version from the release tag |
| `src-tauri/icons/` | Generated from `docs/public/icons/icon-512.png` (`npm run icons`) |

## The one rule

Everything inside the window is the Studio's own UI. Add Rust only for a job a web page
cannot do, and add its JavaScript half to `docs/src/lib/platform.js` in the same change.

The engine (WebKitGTK on Linux, WebView2 on Windows, WKWebView on macOS) shows itself only where an outside website needs it:
OpenRouter's sign-in, in its own window. A video poster opens the video's page in the
default browser, because YouTube and Vimeo players refuse to play inside the app
(`playsEmbeddedVideo` in `docs/src/playground/video-overlay.js`). The main window never navigates away from the
Studio, and the engine's right-click menu keeps only the editing actions. WebKitGTK binds no
browser shortcuts of its own, so the Studio's Ctrl+F and Ctrl+P are the only ones. The Windows
build carries the same trim for WebView2, plus its browser shortcuts off (checked on a
`windows-2025` runner: the right-click menu keeps editing actions, Ctrl+F opens no find bar).
Save As opens owned by the app window, in front of it. On macOS the menu bar keeps only the app menu, Edit (WKWebView
takes Cmd+C, Cmd+V and Cmd+Z through it) and Window. The first window opens at 1440 × 900, or
smaller on a smaller screen, so its edges never start off-screen.
