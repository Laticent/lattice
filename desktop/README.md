# Feybon Studio — desktop

The Studio from the docs site, in a native window. This folder holds only the Tauri
shell. The Studio itself is `docs/`, built once and served from `docs/dist`, so the
website, the installed PWA and this app run the same code.

Why it is shaped this way, and what comes next:
`engineering/decisions/2026-09-24-feybon-studio-desktop.md`.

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
not found). The e2e docs build (`build:e2e`) passes on a Windows runner under npm's default
`cmd.exe` shell since #4131; the release build (`npm --prefix docs run build`, which
`npm run build:windows` runs first) has not yet run on Windows, and D3 runs it there.
`npm run build:deb` builds only the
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

The release tag sets it: `feybon-studio-desktop-v1.2.3` ships 1.2.3. The release workflow
runs `npm run version:from-tag -- <tag>` (or reads `GITHUB_REF_NAME`), which writes the version
into `desktop/package.json`; `tauri.conf.json` reads it from there. The script refuses a tag
the installers cannot take before the build starts: anything but X.Y.Z (no `-beta`, no `-4`:
semver, the MSI and macOS each read a pre-release part differently), or major and minor above
255, or patch above 65535 (the MSI's limits). `--check <tag>`
exits 1 unless the app is already at that version. Between releases, `main` stays at 0.1.0.

### Updates

The app checks for a newer release once per launch, 8 seconds after the Studio opens
(`docs/src/lib/desktop-update.js`). It reads `latest.json` from one fixed GitHub Release,
`feybon-studio-desktop-latest`, never the repo-wide "latest", which is the npm package. The
updater (`tauri-plugin-updater`, called from Rust only) verifies each download against the
public key in `tauri.conf.json` before it installs anything.

| Install | What the person sees |
|---|---|
| Windows, macOS, Linux AppImage | "Feybon Studio X.Y.Z is ready." with **Restart to update**: download, verify, install, restart |
| Linux `.deb`, `.rpm` | "Feybon Studio X.Y.Z is out." with **Download**, which opens the release page: the updater cannot replace a system package |

No release and no network show nothing. The key pair belongs to the owner: the public half
goes in `plugins.updater.pubkey`, the private half and its password in the `desktop-release`
environment's secrets (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`).
No session ever handles the private half. Until the public key arrives, `tauri.conf.json`
carries the placeholder `OWNER_PUBLIC_KEY_PENDING`, and `npm run version:from-tag` (the first
step of a release) refuses to start. `createUpdaterArtifacts` stays off in `tauri.conf.json`, so
a local build needs no key; the release workflow turns it on.

## Releasing the desktop app

`.github/workflows/desktop-release.yml` builds, signs and publishes every installer. Only a pushed tag
releases; a manual run is a dry run.

1. **Put the updater's public key** in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`). A release
   refuses to start while it reads `OWNER_PUBLIC_KEY_PENDING`.
2. **Set the secrets and variables** in the repository's `desktop-release` environment:

   | For | Secrets | Variables |
   |---|---|---|
   | macOS signing and notarization | `APPLE_CERTIFICATE` (the .p12, base64), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` ("Developer ID Application: Laticent (TEAMID)"), `KEYCHAIN_PASSWORD` (any strong password; it locks a keychain that lives for one run), `APPLE_API_ISSUER`, `APPLE_API_KEY` (the Key ID), `APPLE_API_KEY_P8` (the .p8 file's text) | |
   | Windows signing (Azure Artifact Signing, over OIDC: no client secret) | `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | `AZURE_SIGNING_ENDPOINT` (e.g. `https://eus.codesigning.azure.net`), `AZURE_SIGNING_ACCOUNT`, `AZURE_CERT_PROFILE` |
   | Updates, every OS | `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | |

   The Azure app registration needs a federated credential with the subject
   `repo:Laticent/feybon:environment:desktop-release`, and the Artifact Signing Certificate Profile
   Signer role on the signing account.

   **Limit the environment** (Settings → Environments → desktop-release → Deployment branches and
   tags): allow the branch `main` and the tag pattern `feybon-studio-desktop-v*`. Without this, a run
   dispatched from any branch, with an edited workflow, gets every secret above. Allowing only `main`
   refuses every tag push. A required reviewer is optional: each run then asks for approval about three
   times, once per stage that uses the environment (plan, the builds, publish).
3. **Dry-run it:** Actions → "Desktop release (Feybon Studio)" → Run workflow. It builds the version
   `main` carries, signs with whatever secrets exist (a `::warning::` names each platform it left
   unsigned) and uploads the installers and `latest.json` as run artifacts. It creates no release.
4. **Release:** tag a commit of `main` and push the tag:
   `git tag feybon-studio-desktop-v1.0.0 && git push origin feybon-studio-desktop-v1.0.0`.
   The run stops before building if a macOS or Windows signing secret or the updater key is missing.
   It publishes the release `feybon-studio-desktop-v1.0.0` (a draft until every file is on it), then
   uploads `latest.json` to the
   release `feybon-studio-desktop-latest`, which installed copies read. Neither is marked as the
   repository's latest release, which stays the npm package's. A tag below the version `latest.json`
   already offers publishes its release and leaves `latest.json` alone.

Windows signs inside the build: Tauri's `signCommand` (set only in the workflow's `--config` file, so a
local build stays unsigned) runs signtool with Microsoft's Artifact Signing dlib on the app's exe, the NSIS installer and
the MSI, before Tauri signs them for the updater.

## Security and tests

- **The window sets no content security policy of its own** (`"csp": null` in
  `src-tauri/tauri.conf.json`). The Studio page it loads carries the website's strict policy as a
  `<meta>` tag, written into the build by `docs/scripts/csp.mjs`
  (`engineering/decisions/2026-12-11-studio-csp.md`). That policy also allows the app's save channel
  (`ipc:` and `http://ipc.localhost`). Whether the window should set a policy as well is not decided yet.
- **CI builds the app and runs its 9 Rust tests** (`cargo test --locked`) on Linux, macOS and
  Windows, in two jobs in `.github/workflows/ci.yml`:
  - `desktop build (Linux)` runs on a pull request that touches `desktop/`, `ci.yml` or the
    apt-cache action;
  - `desktop build (macOS)` and `desktop build (Windows)` (the `desktop-build-native` job) run on a
    pull request that touches `desktop/`.

  The macOS and Windows legs then build the app with the `selftest` feature and run the **vault self-test**: the app
  loads `selftest/studio/index.html` in place of the Studio and drives the real vault commands through its webview
  (a write lands on disk, an edit on disk reaches the app through the watcher, a case-only rename, a file to the OS
  trash, a path outside the folder refused). It then loads the Studio's own seam, `docs/src/lib/platform.js`
  (compiled into the self-test build), and saves through it: a deck edit written over the deck with
  `vaultHost().write` and read back, a Markdown download and a 3-page PDF export with `saveFile` (the `save_file`
  command). It checks the files on disk: the same bytes, and for the PDF `%PDF-`, `%%EOF` and the page count. No
  person answers the save dialog, so in this build only `save_file` writes to `Saved/` in the vault folder; the
  dialog itself and the Studio's own PDF writer are not covered (`src-tauri/src/selftest.rs` says why). It saves a
  screenshot as the `vault-selftest-<OS>` artifact and exits non-zero on a failed step. Run it locally the same way: the step's `TAURI_CONFIG`, then
  `cargo build --features selftest,tauri/custom-protocol` and `./target/debug/feybon-studio`.

  Both are advisory: they report on the PR, block no merge and do not run in the merge queue. A
  change elsewhere, in `docs/` for example, runs neither.

## Where things live

| Path | What |
|---|---|
| `src-tauri/src/lib.rs` | The Rust half of every seam, one command each (today: `save_file`, `open_pdf`, `sign_in`, `update_check`, `update_install`), plus the main window's navigation policy and the trim of the engine's right-click menu |
| `src-tauri/src/vault.rs` | The vault folder's commands (`vault_*`): decks and assets as real files under `~/Documents/Feybon/` (or `$FEYBON_VAULT_DIR`), every path confined to the folder, every write atomic, a watcher for edits made outside the app. The rules live in `docs/src/lib/vault/desktop.ts` (`docs/src/lib/vault/README.md` §The desktop folder) |
| `docs/src/lib/platform.js` | The JavaScript half. Studio code calls this, never Tauri directly. A seam that only a click reaches gets a sibling module that loads on demand (`docs/src/lib/sign-in.js`) |
| `src-tauri/tauri.conf.json` | Window, installers and identity (`com.laticent.studio`) |
| `scripts/frontend.mjs` · `scripts/version.mjs` · `scripts/release-assets.mjs` | The Studio build before every app build · the version from the release tag · the release's file names and the updater's `latest.json` |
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

Print builds the designed PDF for every layout (1-up, 2-up and 4-up, with or without handout notes, on the
handout grid) and opens it in the system PDF viewer on every OS (`openPdf`, `open_pdf`, which opens PDFs only and
writes to the app's own cache folder), because the app opens no browser tabs; Print lives in the viewer. The owner
chose this on 2026-12-15 over printing an HTML page through the engine's dialog, which WebKitGTK cannot paginate
(see `engineering/gotchas/browser-engine.md`, "The Linux desktop app prints a 16:9 deck cropped on A4").
