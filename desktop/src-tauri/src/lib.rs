//! Lattice Studio desktop: the Studio from the docs site in a native window.
//!
//! This crate is deliberately thin. The Studio is the same static build the website
//! ships (`docs/dist`), so everything inside the window is the Studio's own UI. Rust
//! owns only the jobs a web page cannot do, one command per seam. The JavaScript
//! half of every seam lives in `docs/src/lib/platform.js`; keep the two in step.
//! Why the split is drawn here: engineering/decisions/2026-09-24-lattice-studio-desktop.md.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;

use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request};
use tauri::webview::NewWindowResponse;
use tauri::{Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// The header `platform.js` puts the suggested file name in. A raw IPC body carries
/// only bytes, so the name rides alongside, URI-encoded (a header value is ASCII).
const FILENAME_HEADER: &str = "x-lattice-filename";

/// Save bytes the Studio produced (a PDF, a PPTX, a deck's Markdown, a backup zip)
/// to a file the user picks in the OS save dialog.
///
/// Returns `true` when the file was written and `false` when the user dismissed the
/// dialog. The body is the RAW bytes, not JSON: a 20MB PDF encoded as a JSON number
/// array is roughly 70MB of text to build, send and parse.
///
/// `async` so Tauri runs it off the main thread. The dialog call below blocks until
/// the user answers, and blocking the main thread would freeze the event loop that
/// has to draw that very dialog.
#[tauri::command]
async fn save_file(app: tauri::AppHandle, window: tauri::Window, request: Request<'_>) -> Result<bool, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("save_file expects a raw byte body".into());
    };
    let name = request
        .headers()
        .get(FILENAME_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned())
        .unwrap_or_else(|| "untitled".into());

    // Owned by the window that asked: without an owner, Windows opened Save As behind the app
    // window (found on the windows-2025 runner, plan #4024 D1), where a person may never see it.
    let mut dialog = app.dialog().file().set_parent(&window).set_file_name(safe_file_name(&name));
    if let Some(ext) = extension_of(&name) {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext.as_str()]);
    }
    let Some(picked) = dialog.blocking_save_file() else {
        return Ok(false);
    };
    let path: PathBuf = picked.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| format!("could not write {}: {e}", path.display()))?;
    Ok(true)
}

/// Open a PDF the Studio produced (its print PDF) in the system PDF viewer, where Print lives.
///
/// Why a seam: WebKitGTK (Linux) prints from a web page on the paper its print dialog
/// starts with (A4 or Letter by locale). It ignores CSS `@page` size and margin, prints
/// a landscape sheet blank, and does not break pages between flex items, so a 16:9 deck
/// came out cropped on A4. The Studio's print PDF already fixes the paper, the margin and
/// one slide per page; the system viewer then prints that file as it is.
///
/// PDF ONLY, on purpose: the OS opens the file with whatever app its type names, and any
/// script in the page can call this, so a page-chosen `.bat` or `.desktop` would run. The
/// bytes must start `%PDF-` and the name always ends `.pdf`. The file goes to the app's own
/// per-user cache folder, not the shared temporary folder, where another user could plant a
/// link at the name. A second print of the same deck overwrites the first.
#[tauri::command]
async fn open_pdf(app: tauri::AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("open_pdf expects a raw byte body".into());
    };
    if !is_pdf(bytes) {
        return Err("open_pdf opens PDF files only".into());
    }
    let name = request
        .headers()
        .get(FILENAME_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned())
        .unwrap_or_else(|| "untitled".into());
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("print");
    std::fs::create_dir_all(&dir).map_err(|e| format!("could not make {}: {e}", dir.display()))?;
    let path = dir.join(pdf_file_name(&name));
    std::fs::write(&path, bytes).map_err(|e| format!("could not write {}: {e}", path.display()))?;
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

fn is_pdf(bytes: &[u8]) -> bool {
    bytes.starts_with(b"%PDF-")
}

/// A safe file name that always ends `.pdf`, whatever the page sent.
fn pdf_file_name(name: &str) -> String {
    let base = safe_file_name(name);
    let stem = match extension_of(&base) {
        Some(_) => base.rsplit_once('.').map_or(base.as_str(), |(s, _)| s),
        None => base.as_str(),
    };
    let stem = stem.trim().trim_end_matches(['.', ' ']);
    format!("{}.pdf", if stem.is_empty() { "untitled" } else { stem })
}

/// The paper the Print drawer picked, for the next print from the page (Linux only).
///
/// Why: WebKitGTK prints on the paper its print dialog starts with (A4 or Letter by locale)
/// and reads neither CSS `@page` size nor margin, so a 16:9 deck came out cropped on A4. The
/// page calls this just before `print()`; the WebView's `print` signal then hands the dialog
/// this paper and the drawer's 9 mm margins (`print_on_the_drawer_sheet`). The page's print CSS
/// sizes each slide to the page width (`buildFluidPrintCss`, docs/src/components/studio/print-sheet-fluid.mjs), so a person who changes
/// the paper in the dialog still gets every slide whole. A no-op on Windows and macOS, whose
/// engines read `@page`.
#[derive(serde::Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct PrintSheet {
    width_mm: f64,
    height_mm: f64,
    /// What the dialog calls the paper, e.g. "US Legal, landscape".
    label: String,
}

/// Taken by the next print, so a later print from elsewhere (Print source) keeps the dialog's
/// own paper.
static PRINT_SHEET: Mutex<Option<PrintSheet>> = Mutex::new(None);

#[tauri::command]
fn print_sheet(sheet: PrintSheet) -> Result<(), String> {
    if !(sheet.width_mm.is_finite() && sheet.height_mm.is_finite() && (50.0..=2000.0).contains(&sheet.width_mm) && (50.0..=2000.0).contains(&sheet.height_mm)) {
        return Err("print_sheet: paper size out of range".into());
    }
    *PRINT_SHEET.lock().map_err(|e| e.to_string())? = Some(sheet);
    Ok(())
}

/// The drawer's safe margin, the same 9 mm `lib/core/print-sheet.mjs` holds (`PRINT_SAFE_PX`).
const PRINT_MARGIN_MM: f64 = 9.0;

/// Where a person downloads a release by hand: the deb and rpm installs, which Tauri's
/// updater cannot replace, get this page instead of a self-update.
const RELEASE_PAGE: &str = "https://github.com/Laticent/lattice/releases/tag/lattice-studio-desktop-v";

/// A newer release, as the Studio's update prompt shows it.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateOffer {
    version: String,
    /// True where the updater replaces the app itself (Windows, macOS, the Linux AppImage).
    /// False for a deb or rpm install: the prompt links `page` instead.
    installs_itself: bool,
    page: String,
}

/// The update `update_check` found, kept for `update_install`, so the page never holds it.
static PENDING_UPDATE: Mutex<Option<tauri_plugin_updater::Update>> = Mutex::new(None);

/// Ask the release feed (`plugins.updater` in tauri.conf.json) for a newer version.
/// `None` when this is the newest. The updater checks the release's signature against the
/// public key in tauri.conf.json before `update_install` runs anything it downloaded.
#[tauri::command]
async fn update_check(app: tauri::AppHandle) -> Result<Option<UpdateOffer>, String> {
    use tauri_plugin_updater::UpdaterExt;
    let Some(update) = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let offer = UpdateOffer {
        page: format!("{RELEASE_PAGE}{}", update.version),
        version: update.version.clone(),
        installs_itself: installs_itself(),
    };
    *PENDING_UPDATE.lock().map_err(|e| e.to_string())? = Some(update);
    Ok(Some(offer))
}

/// Download the update `update_check` found, verify its signature, install it and restart.
#[tauri::command]
async fn update_install(app: tauri::AppHandle) -> Result<(), String> {
    let update = PENDING_UPDATE.lock().map_err(|e| e.to_string())?.take().ok_or("no update to install")?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart()
}

/// On Linux, Tauri's updater replaces only an AppImage, which sets `APPIMAGE` to its own path.
fn installs_itself() -> bool {
    !cfg!(target_os = "linux") || std::env::var_os("APPIMAGE").is_some()
}

/// The dialog's suggested name, reduced to a bare file name that every OS accepts. The
/// Studio builds names from deck titles and upload names, and either can hold a `/` (the
/// dialog would read it as a folder) or a character Windows refuses in a name
/// (`<>:"|?*`, control characters, a trailing dot or space). Cleaned on every platform,
/// so a file saved on Linux keeps a name that opens on Windows.
fn safe_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || matches!(c, '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*') { '-' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches(['.', ' ']);
    if trimmed.is_empty() { "untitled".into() } else { trimmed.into() }
}

fn extension_of(name: &str) -> Option<String> {
    let (_, ext) = name.rsplit_once('.')?;
    (!ext.is_empty() && ext.len() <= 8 && ext.chars().all(|c| c.is_ascii_alphanumeric())).then(|| ext.to_ascii_lowercase())
}

// THE STUDIO IS THE WHOLE APP (engineering/decisions/2026-09-24-lattice-studio-desktop.md,
// "The owner's direction"). The user should never meet the browser engine underneath: no
// engine find bar, no Back to a page that is not the Studio, no browser menus. So the
// main window only ever shows the app's own pages, everything outside opens in the default
// browser, and the one external site the app must show (OpenRouter sign-in) gets its own
// window that closes itself.

/// Is `url` one of the app's own pages, or a frame the Studio builds itself? The app is
/// served as `tauri://localhost` (Linux, macOS) or `http://tauri.localhost` (Windows);
/// previews and exports use `about:srcdoc`, `blob:` and `data:` frames. Slides cannot carry
/// iframes (the sanitizer forbids them), and in the app a video poster opens the video's page
/// in the browser instead of mounting the provider's player (`playsEmbeddedVideo` in
/// `docs/src/playground/video-overlay.js` says why), so no third-party frame needs a pass here.
fn is_app_url(url: &Url, dev_url: Option<&Url>) -> bool {
    match url.scheme() {
        "tauri" | "about" | "blob" | "data" => true,
        "http" | "https" => {
            url.host_str() == Some("tauri.localhost")
                || dev_url.is_some_and(|d| d.origin() == url.origin())
        }
        _ => false,
    }
}

/// A web address the default browser should open instead of the app.
fn is_external_web(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "mailto")
}

/// Sign in to an external service (today, OpenRouter's OAuth) in a separate window.
///
/// The Studio passes the sign-in URL and the `callback` it registered with the service.
/// When the service sends the window to `callback`, the window stops that navigation,
/// closes, and this returns the full callback URL (the Studio reads `?code=` from it).
/// Closing the window first returns `None`. The callback address is never loaded, so
/// nothing has to listen on it.
///
/// Only OpenRouter's own pages may start a sign-in: the window carries the app's name, so a
/// script that got into the Studio must not be able to open a look-alike page in it.
#[tauri::command]
async fn sign_in(app: tauri::AppHandle, url: String, callback: String) -> Result<Option<String>, String> {
    let start = Url::parse(&url).map_err(|e| e.to_string())?;
    if !is_sign_in_start(&start) {
        return Err("sign-in must start on an https://openrouter.ai page".into());
    }
    let callback_url = Url::parse(&callback).map_err(|e| e.to_string())?;
    if !is_loopback_callback(&callback_url) {
        return Err("the sign-in callback must be an http://localhost address".into());
    }

    // The newest call owns the window. The Studio sends one call at a time (sign-in.js), so a
    // second one arrives only from a page that reloaded while the window was open. That page
    // made a new PKCE verifier, and the call that opened the window has no page left to answer.
    // So the window moves to the new sign-in page, and its answer goes to the new call; the old
    // call's channel closes and it returns `None`. (Closing the window and building a new one
    // fails: the close is only queued, so the label is still taken when the new one is built.)
    let open = app.get_webview_window(SIGN_IN_LABEL);
    // A window that is already closing still answers to its label until it is destroyed. Taking
    // it over would send the new call to a window about to vanish, whose `Destroyed` would then
    // answer the new call `None`. So a call in that gap ends as closed at once and leaves the
    // waiting slot alone; the next Connect finds the label free and opens a fresh window.
    if open.is_some() && CLOSING.load(Ordering::SeqCst) {
        return Ok(None);
    }
    // Each window has an id, and the waiting call records the window that serves it. A window
    // answers only its own caller, so the `Destroyed` of a window already gone cannot answer a
    // call made for the next one. (Tauri drops the label before it runs `Destroyed`, so a new
    // call can land in that gap and open a fresh window.)
    let window_id = match &open {
        Some(_) => SERVING.load(Ordering::SeqCst),
        None => {
            let id = WINDOW_SEQ.fetch_add(1, Ordering::SeqCst) + 1;
            SERVING.store(id, Ordering::SeqCst);
            id
        }
    };
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<String>>();
    *PENDING.lock().map_err(|e| e.to_string())? = Some(Pending { tx, callback: callback_url, window: window_id });

    if let Some(open) = open {
        let _ = open.navigate(start);
        let _ = open.unminimize();
        let _ = open.set_focus();
    } else {
        let on_nav_app = app.clone();
        let popup_app = app.clone();
        let window = WebviewWindowBuilder::new(&app, SIGN_IN_LABEL, WebviewUrl::External(start))
            .title("Sign in - Lattice Studio")
            .inner_size(520.0, 720.0)
            .center()
            .on_navigation(move |nav| {
                if pending_callback().is_some_and(|cb| is_callback(nav, &cb)) {
                    CLOSING.store(true, Ordering::SeqCst);
                    answer(window_id, Some(nav.to_string()));
                    if let Some(w) = on_nav_app.get_webview_window(SIGN_IN_LABEL) {
                        let _ = w.close();
                    }
                    return false;
                }
                // Providers move between their own https pages (OpenRouter, then Google or
                // GitHub). Anything that is not https stays out of this window.
                nav.scheme() == "https"
            })
            .on_new_window(move |url, _features| {
                // A provider's popup ("Sign in with Google" through window.open) opens in this
                // same window rather than as a bare engine window. Redirect-based sign-in, which
                // OpenRouter uses, never takes this path.
                if url.scheme() == "https" {
                    if let Some(w) = popup_app.get_webview_window(SIGN_IN_LABEL) {
                        let _ = w.navigate(url);
                    }
                }
                NewWindowResponse::Deny
            })
            .build()
            .map_err(|e| e.to_string())?;
        CLOSING.store(false, Ordering::SeqCst);
        window.on_window_event(move |event| match event {
            WindowEvent::CloseRequested { .. } => CLOSING.store(true, Ordering::SeqCst),
            WindowEvent::Destroyed => {
                answer(window_id, None);
                CLOSING.store(false, Ordering::SeqCst);
            }
            _ => {}
        });
    }

    // A closed channel means a newer call took the window over: this one ends as closed.
    Ok(rx.await.unwrap_or(None))
}

/// The call waiting on the sign-in window, the callback it registered, and the id of the
/// window that serves it.
struct Pending {
    tx: tokio::sync::oneshot::Sender<Option<String>>,
    callback: Url,
    window: u64,
}

static PENDING: Mutex<Option<Pending>> = Mutex::new(None);

/// True from the moment the sign-in window starts to close until it is destroyed.
static CLOSING: AtomicBool = AtomicBool::new(false);

/// The last window id handed out, and the id of the window open now.
static WINDOW_SEQ: AtomicU64 = AtomicU64::new(0);
static SERVING: AtomicU64 = AtomicU64::new(0);

/// Answer the waiting call, once, if window `window` is the one serving it.
fn answer(window: u64, value: Option<String>) {
    let Ok(mut slot) = PENDING.lock() else { return };
    if slot.as_ref().is_some_and(|p| p.window == window) {
        if let Some(p) = slot.take() {
            let _ = p.tx.send(value);
        }
    }
}

fn pending_callback() -> Option<Url> {
    PENDING.lock().ok().and_then(|g| g.as_ref().map(|p| p.callback.clone()))
}

/// Only OpenRouter's own https pages start a sign-in.
fn is_sign_in_start(url: &Url) -> bool {
    url.scheme() == "https" && url.host_str() == Some("openrouter.ai")
}

const SIGN_IN_LABEL: &str = "sign-in";

fn is_loopback_callback(url: &Url) -> bool {
    url.scheme() == "http" && matches!(url.host_str(), Some("localhost") | Some("127.0.0.1"))
}

/// Does this navigation land on the registered callback? Same origin and path; the
/// service adds its own query (`?code=...`).
fn is_callback(nav: &Url, callback: &Url) -> bool {
    nav.origin() == callback.origin() && nav.path() == callback.path()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // macOS shows a menu bar for every app; Tauri's default adds File, View and Help. The
    // Studio is the whole app, so the bar keeps only what macOS itself expects (see
    // `studio_menu`). Linux and Windows show no menu bar.
    #[cfg(target_os = "macos")]
    let builder = builder.menu(studio_menu);
    builder
        .plugin(tauri_plugin_dialog::init())
        // Called from Rust only (`update_check`, `update_install`), like the opener below.
        .plugin(tauri_plugin_updater::Builder::new().build())
        // The opener is called from Rust only (the navigation and new-window handlers
        // below). Its default build also injects a page script that cancels every
        // target=_blank click and asks the plugin over IPC instead; the page has no
        // plugin permissions (capabilities/default.json), so that call fails silently
        // and the link goes nowhere. Off, so the click reaches `on_new_window`.
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .invoke_handler(tauri::generate_handler![save_file, open_pdf, print_sheet, sign_in, update_check, update_install])
        .setup(|app| {
            let mut config = app
                .config()
                .app
                .windows
                .iter()
                .find(|w| w.label == "main")
                .cloned()
                .ok_or("tauri.conf.json has no main window")?;
            if let Ok(Some(monitor)) = app.primary_monitor() {
                let area = monitor.work_area().size.to_logical::<f64>(monitor.scale_factor());
                fit_to_screen(&mut config, area.width, area.height);
            }
            let dev_url = if cfg!(debug_assertions) { app.config().build.dev_url.clone() } else { None };
            let nav_app = app.handle().clone();
            let popup_app = app.handle().clone();
            let window = WebviewWindowBuilder::from_config(app.handle(), &config)?
                .on_navigation(move |url| {
                    if is_app_url(url, dev_url.as_ref()) {
                        return true;
                    }
                    // Never leave the Studio. A link to the web opens in the browser;
                    // anything else (a file:, a custom scheme) goes nowhere.
                    if is_external_web(url) {
                        let _ = nav_app.opener().open_url(url.as_str(), None::<&str>);
                    }
                    false
                })
                .on_new_window(move |url, _features| {
                    // window.open and target=_blank: the default browser, never a second
                    // engine window.
                    if is_external_web(&url) {
                        let _ = popup_app.opener().open_url(url.as_str(), None::<&str>);
                    }
                    NewWindowResponse::Deny
                })
                .build()?;
            hide_the_engine(&window);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Lattice Studio failed to start");
}

/// The share of the screen's work area (the screen less the dock or taskbar) the first
/// window may take, so its edges and title bar never open off-screen.
const SCREEN_SHARE: f64 = 0.92;

/// Shrink the configured window (1440 x 900, tauri.conf.json) to fit a smaller screen. On a
/// 1024 x 768 display the full size opened with its left edge off-screen (macOS runner, plan
/// #4024 D1). The minimum size shrinks with it, so the window can still be resized smaller.
fn fit_to_screen(config: &mut tauri::utils::config::WindowConfig, screen_w: f64, screen_h: f64) {
    if screen_w <= 0.0 || screen_h <= 0.0 {
        return;
    }
    config.width = config.width.min(screen_w * SCREEN_SHARE).floor();
    config.height = config.height.min(screen_h * SCREEN_SHARE).floor();
    config.min_width = config.min_width.map(|m| m.min(config.width));
    config.min_height = config.min_height.map(|m| m.min(config.height));
}

/// The macOS menu bar, cut to what macOS itself expects of every app: the app menu (About,
/// Hide, Quit), Edit and Window. Edit stays because WKWebView takes Cmd+C, Cmd+V, Cmd+Z and
/// Cmd+A only through it. File (Close Window), View (Full Screen) and Help, Tauri's default
/// extras, go: Close and Full Screen stay under Window, and the Studio has its own help.
#[cfg(target_os = "macos")]
fn studio_menu(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{AboutMetadata, Menu, PredefinedMenuItem as P, Submenu};
    let info = app.package_info();
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        ..Default::default()
    };
    let app_menu = Submenu::with_items(
        app,
        info.name.clone(),
        true,
        &[
            &P::about(app, None, Some(about))?,
            &P::separator(app)?,
            &P::services(app, None)?,
            &P::separator(app)?,
            &P::hide(app, None)?,
            &P::hide_others(app, None)?,
            &P::show_all(app, None)?,
            &P::separator(app)?,
            &P::quit(app, None)?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &P::undo(app, None)?,
            &P::redo(app, None)?,
            &P::separator(app)?,
            &P::cut(app, None)?,
            &P::copy(app, None)?,
            &P::paste(app, None)?,
            &P::select_all(app, None)?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &P::minimize(app, None)?,
            &P::maximize(app, None)?,
            &P::fullscreen(app, None)?,
            &P::separator(app)?,
            &P::close_window(app, None)?,
        ],
    )?;
    Menu::with_items(app, &[&app_menu, &edit, &window])
}

/// The right-click menu keeps only the editing actions: cut, copy, paste, select all and
/// spelling. Everything that belongs to a browser (Back, Reload, Save as, Print, Inspect)
/// goes, and a menu with nothing left does not open at all. Done in the engine, not in the
/// page, because a page's `contextmenu` listener cannot reach inside the Studio's preview
/// frames. WebKitGTK (Linux) binds no browser shortcuts, so the menu is all there is to trim.
#[cfg(target_os = "linux")]
fn hide_the_engine(window: &tauri::WebviewWindow) {
    let _ = window.with_webview(|webview| {
        use webkit2gtk::{ContextMenuAction, ContextMenuExt, ContextMenuItemExt, WebViewExt};
        const KEEP: &[ContextMenuAction] = &[
            ContextMenuAction::Cut,
            ContextMenuAction::Copy,
            ContextMenuAction::Paste,
            ContextMenuAction::PasteAsPlainText,
            ContextMenuAction::Delete,
            ContextMenuAction::SelectAll,
            ContextMenuAction::InputMethods,
            ContextMenuAction::Unicode,
            ContextMenuAction::SpellingGuess,
            ContextMenuAction::NoGuessesFound,
            ContextMenuAction::IgnoreSpelling,
            ContextMenuAction::LearnSpelling,
        ];
        print_on_the_drawer_sheet(&webview.inner());
        webview.inner().connect_context_menu(|_, menu, _, _| {
            for item in menu.items() {
                if !KEEP.contains(&item.stock_action()) {
                    menu.remove(&item);
                }
            }
            // `true` = handled: an empty menu is not shown at all.
            menu.n_items() == 0
        });
    });
}

/// Hand the print dialog the paper `print_sheet` set. Returning `false` lets WebKitGTK's own
/// handler run its dialog for the frame that called `print()` (a handler that printed by itself
/// would print the main page instead). The paper is a custom size in PORTRAIT orientation even
/// when it is wider than tall: WebKitGTK prints a landscape page setup as blank pages.
#[cfg(target_os = "linux")]
fn print_on_the_drawer_sheet(view: &webkit2gtk::WebView) {
    use webkit2gtk::{PrintOperationExt, WebViewExt};
    view.connect_print(|_, operation| {
        let Some(sheet) = PRINT_SHEET.lock().ok().and_then(|mut s| s.take()) else {
            return false;
        };
        let setup = gtk::PageSetup::new();
        setup.set_paper_size(&gtk::PaperSize::new_custom("lattice-sheet", &sheet.label, sheet.width_mm, sheet.height_mm, gtk::Unit::Mm));
        setup.set_orientation(gtk::PageOrientation::Portrait);
        for set in [gtk::PageSetup::set_top_margin, gtk::PageSetup::set_bottom_margin, gtk::PageSetup::set_left_margin, gtk::PageSetup::set_right_margin] {
            set(&setup, PRINT_MARGIN_MM, gtk::Unit::Mm);
        }
        operation.set_page_setup(&setup);
        false
    });
}

/// The same trim on WebView2 (Windows). Its items carry names, not stock actions.
#[cfg(windows)]
const MENU_KEEP_WEBVIEW2: &[&str] = &[
    "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll", "undo", "redo", "emoji", "spellCheck",
];

/// WebView2 (Windows) answers Ctrl+F, Ctrl+P, F5, Ctrl+R and friends with Edge's own UI.
/// The Studio owns those keys, so the engine's are switched off, and the right-click menu
/// is trimmed (see `MENU_KEEP_WEBVIEW2`). WebKitGTK binds none of those keys.
#[cfg(windows)]
fn hide_the_engine(window: &tauri::WebviewWindow) {
    let _ = window.with_webview(|webview| unsafe {
        use webview2_com::ContextMenuRequestedEventHandler;
        use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Settings3, ICoreWebView2_11};
        use windows::core::{Interface, PWSTR};
        let Ok(core) = webview.controller().CoreWebView2() else { return };
        if let Ok(settings) = core.Settings() {
            if let Ok(settings3) = settings.cast::<ICoreWebView2Settings3>() {
                let _ = settings3.SetAreBrowserAcceleratorKeysEnabled(false);
            }
        }
        let Ok(core11) = core.cast::<ICoreWebView2_11>() else { return };
        let handler = ContextMenuRequestedEventHandler::create(Box::new(|_, args| {
            let Some(args) = args else { return Ok(()) };
            let items = args.MenuItems()?;
            let mut count = 0u32;
            items.Count(&mut count)?;
            for i in (0..count).rev() {
                let item = items.GetValueAtIndex(i)?;
                let mut name = PWSTR::null();
                item.Name(&mut name)?;
                let name = webview2_com::take_pwstr(name);
                if !MENU_KEEP_WEBVIEW2.contains(&name.as_str()) {
                    items.RemoveValueAtIndex(i)?;
                }
            }
            items.Count(&mut count)?;
            if count == 0 {
                args.SetHandled(true)?;
            }
            Ok(())
        }));
        let mut token = 0i64;
        let _ = core11.add_ContextMenuRequested(&handler, &mut token);
    });
}

// macOS (WKWebView) gets its own trim once the app has run on a Mac (#4024).
#[cfg(not(any(windows, target_os = "linux")))]
fn hide_the_engine(_window: &tauri::WebviewWindow) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_window_fits_a_small_screen_and_keeps_its_size_on_a_big_one() {
        let window = |w: f64, h: f64| {
            let mut c = tauri::utils::config::WindowConfig {
                width: 1440.0,
                height: 900.0,
                min_width: Some(820.0),
                min_height: Some(560.0),
                ..Default::default()
            };
            fit_to_screen(&mut c, w, h);
            (c.width, c.height, c.min_width, c.min_height)
        };
        assert_eq!(window(2560.0, 1415.0), (1440.0, 900.0, Some(820.0), Some(560.0)));
        assert_eq!(window(1024.0, 743.0), (942.0, 683.0, Some(820.0), Some(560.0)));
        assert_eq!(window(800.0, 575.0), (736.0, 529.0, Some(736.0), Some(529.0)));
        assert_eq!(window(0.0, 0.0), (1440.0, 900.0, Some(820.0), Some(560.0)));
    }

    #[test]
    fn a_slash_in_a_deck_title_cannot_become_a_folder() {
        assert_eq!(safe_file_name("Q3 / Q4 review.pdf"), "Q3 - Q4 review.pdf");
        assert_eq!(safe_file_name("  "), "untitled");
    }

    #[test]
    fn a_name_windows_refuses_is_cleaned_on_every_platform() {
        assert_eq!(safe_file_name("Q3: plan?.pdf"), "Q3- plan-.pdf");
        assert_eq!(safe_file_name("a<b>c\"d|e*f.md"), "a-b-c-d-e-f.md");
        assert_eq!(safe_file_name("notes.txt. "), "notes.txt");
        assert_eq!(safe_file_name("tab\there.pdf"), "tab-here.pdf");
        assert_eq!(safe_file_name("..."), "untitled");
    }

    #[test]
    fn the_main_window_keeps_only_the_app_s_own_pages() {
        let ok = |u: &str| is_app_url(&Url::parse(u).unwrap(), None);
        assert!(ok("tauri://localhost/studio/"));
        assert!(ok("http://tauri.localhost/studio/?deck=1"));
        assert!(ok("about:srcdoc"));
        assert!(ok("blob:http://tauri.localhost/1f2e"));
        assert!(!ok("https://openrouter.ai/auth?callback_url=x"));
        assert!(!ok("http://localhost:4321/studio/"));
        assert!(!ok("file:///etc/passwd"));
        let dev = Url::parse("http://localhost:4321/studio/").unwrap();
        assert!(is_app_url(&Url::parse("http://localhost:4321/other").unwrap(), Some(&dev)));
    }

    #[test]
    fn only_openrouter_starts_a_sign_in() {
        let ok = |u: &str| is_sign_in_start(&Url::parse(u).unwrap());
        assert!(ok("https://openrouter.ai/auth?callback_url=http://localhost:3000/x&code_challenge=abc"));
        assert!(!ok("http://openrouter.ai/auth"));
        assert!(!ok("https://openrouter.ai.evil.example/auth"));
        assert!(!ok("https://evil.example/openrouter.ai/auth"));
        assert!(!ok("https://accounts.google.com/o/oauth2/auth"));
    }

    #[test]
    fn a_newer_call_takes_the_answer_and_the_older_one_ends() {
        let cb = Url::parse("http://localhost:3000/lattice-studio/oauth").unwrap();
        let (old_tx, mut old_rx) = tokio::sync::oneshot::channel();
        *PENDING.lock().unwrap() = Some(Pending { tx: old_tx, callback: cb.clone(), window: 1 });
        let (new_tx, mut new_rx) = tokio::sync::oneshot::channel();
        *PENDING.lock().unwrap() = Some(Pending { tx: new_tx, callback: cb.clone(), window: 2 });
        // The replaced caller's channel is closed: it ends as `None` (closed), never hangs.
        assert!(old_rx.try_recv().is_err());
        assert_eq!(pending_callback(), Some(cb));
        // The old window's `Destroyed` arrives late: it must not answer the call window 2 serves.
        answer(1, None);
        assert!(new_rx.try_recv().is_err(), "window 1 answered window 2's caller");
        answer(2, Some("http://localhost:3000/lattice-studio/oauth?code=abc".into()));
        assert_eq!(new_rx.try_recv().unwrap().as_deref(), Some("http://localhost:3000/lattice-studio/oauth?code=abc"));
        // Answered once: a later close finds no one waiting.
        answer(2, None);
        assert_eq!(pending_callback(), None);
    }

    #[test]
    fn the_sign_in_window_stops_only_at_its_own_callback() {
        let cb = Url::parse("http://localhost:3000/lattice-studio/oauth").unwrap();
        assert!(is_loopback_callback(&cb));
        assert!(!is_loopback_callback(&Url::parse("https://evil.example/cb").unwrap()));
        assert!(is_callback(&Url::parse("http://localhost:3000/lattice-studio/oauth?code=abc").unwrap(), &cb));
        assert!(!is_callback(&Url::parse("http://localhost:3001/lattice-studio/oauth?code=abc").unwrap(), &cb));
        assert!(!is_callback(&Url::parse("http://localhost:3000/other?code=abc").unwrap(), &cb));
    }

    #[test]
    fn print_sheet_takes_a_real_paper_size_only() {
        let sheet = |w: f64, h: f64| PrintSheet { width_mm: w, height_mm: h, label: "x".into() };
        assert!(print_sheet(sheet(355.6, 215.9)).is_ok());
        assert_eq!(PRINT_SHEET.lock().unwrap().take(), Some(sheet(355.6, 215.9)));
        for (w, h) in [(0.0, 215.9), (355.6, f64::NAN), (5000.0, 215.9), (-1.0, -1.0)] {
            assert!(print_sheet(sheet(w, h)).is_err(), "{w} x {h}");
        }
        assert_eq!(PRINT_SHEET.lock().unwrap().take(), None);
    }

    #[test]
    fn open_pdf_opens_only_a_pdf_and_always_names_it_pdf() {
        assert!(is_pdf(b"%PDF-1.7\n..."));
        assert!(!is_pdf(b"@echo off"));
        assert!(!is_pdf(b""));
        assert_eq!(pdf_file_name("Q3 review.pdf"), "Q3 review.pdf");
        assert_eq!(pdf_file_name("run.bat"), "run.pdf");
        assert_eq!(pdf_file_name("evil.desktop"), "evil.pdf");
        assert_eq!(pdf_file_name("../../.bashrc"), "..-..-.pdf"); // flat: no folder, never .bashrc
        assert_eq!(pdf_file_name("deck"), "deck.pdf");
        assert_eq!(pdf_file_name("a.tar.gz"), "a.tar.pdf");
    }

    #[test]
    fn the_filter_comes_from_a_plain_extension_only() {
        assert_eq!(extension_of("deck.PDF").as_deref(), Some("pdf"));
        assert_eq!(extension_of("lattice-assets.zip").as_deref(), Some("zip"));
        assert_eq!(extension_of("no-extension"), None);
        assert_eq!(extension_of("weird.tar gz"), None);
    }
}
