//! The vault self-test (cargo feature `selftest`, never in a shipped build): CI's macOS and Windows legs build the
//! app with it, load `desktop/selftest/studio/index.html` in place of the Studio, and that page drives the real
//! vault commands through the webview's IPC: a write lands on disk, an edit made on disk reaches the page through
//! the watcher, a rename that only changes letter case, and a file sent to the OS trash. These two commands are
//! the "outside" the page cannot be: a file manager writing and reading the folder, and the end of the run.
//!
//! It also drives the Studio's own save seam: the page loads `docs/src/lib/platform.js` (handed over by
//! `seam_script`, compiled in) and calls `vaultHost().write` for a deck edit and `saveFile` for a Markdown download
//! and a PDF export, which reach the real `vault_write` and `save_file` commands. No person is there to answer the
//! save dialog, so in this build only `save_file` writes to `Saved/` in the vault folder (`save_target`); everything
//! after the dialog is the shipped code. No new command and no new permission: the page calls `save_file` and
//! `vault_write` through the app's `default` capability, as the Studio does. The PDF is built by the page from
//! canvas pages the webview encodes: the Studio's own writer (`lib/core/pdf-compose`, `pdf-export-worker.js`) needs
//! the docs build, which this step does not run, so it is not covered here, and neither is the dialog itself.
//!
//! Run: see the `desktop build` steps in `.github/workflows/ci.yml` (`FEYBON_SELFTEST_SHOT` names the screenshot).

use std::path::PathBuf;
use std::time::Duration;

use tauri::Manager;

use crate::vault::{resolve_file, root_of, VaultState};

/// The Studio's host seam, verbatim from the docs site's source: the page imports these, not a copy.
const HOST_JS: &str = include_str!("../../../docs/src/lib/host.js");
const PLATFORM_JS: &str = include_str!("../../../docs/src/lib/platform.js");

/// Runs before the self-test page: puts the seam's two modules on `window.__FEYBON_SEAM__` as source text.
pub fn seam_script() -> String {
    format!("window.__FEYBON_SEAM__ = {};", serde_json::json!({ "host.js": HOST_JS, "platform.js": PLATFORM_JS }))
}

/// The save dialog's answer in this build: `Saved/<name>` in the vault folder (`name` already cleaned by
/// `save_file`'s `safe_file_name`, as the dialog's suggestion is).
pub fn save_target(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    let dir = root_of(&app.state::<VaultState>())?.join("Saved");
    std::fs::create_dir_all(&dir).map_err(|e| format!("could not make {}: {e}", dir.display()))?;
    Ok(dir.join(name))
}

/// How long the page has to report before the app exits on its own, failed.
const DEADLINE: Duration = Duration::from_secs(120);

/// Exit failed if the page never reports (it did not load, or a step hung).
pub fn arm_deadline(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(DEADLINE);
        eprintln!("selftest: no report after {}s", DEADLINE.as_secs());
        app.exit(2);
    });
}

/// Write a file in the folder the way another program does: straight to disk, past the vault.
#[tauri::command]
pub async fn selftest_outside_write(state: tauri::State<'_, VaultState>, path: String, text: String) -> Result<(), String> {
    std::fs::write(resolve_file(&root_of(&state)?, &path)?, text).map_err(|e| e.to_string())
}

/// Read a file in the folder straight from disk, past the vault: its raw bytes (a PDF is not text).
#[tauri::command]
pub async fn selftest_outside_read(state: tauri::State<'_, VaultState>, path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = std::fs::read(resolve_file(&root_of(&state)?, &path)?).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// The page's verdict: print the log, take a screenshot of the screen, and exit 0 (passed) or 1.
#[tauri::command]
pub async fn selftest_done(app: tauri::AppHandle, ok: bool, log: String) -> Result<(), String> {
    println!("{log}");
    println!("selftest: {}", if ok { "PASSED" } else { "FAILED" });
    if let Ok(shot) = std::env::var("FEYBON_SELFTEST_SHOT") {
        if let Err(e) = screenshot(&shot) {
            eprintln!("selftest: no screenshot: {e}");
        }
    }
    app.exit(if ok { 0 } else { 1 });
    Ok(())
}

fn screenshot(path: &str) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("screencapture").args(["-x", path]).status()?;
    #[cfg(windows)]
    let status = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            &format!(
                "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; \
                 $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); \
                 $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('{}')",
                path.replace('\'', "''")
            ),
        ])
        .status()?;
    #[cfg(target_os = "linux")]
    let status = std::process::Command::new("import").args(["-window", "root", path]).status()?;
    if status.success() {
        Ok(())
    } else {
        Err(std::io::Error::other(format!("exit {status}")))
    }
}
