//! The vault self-test (cargo feature `selftest`, never in a shipped build): CI's macOS and Windows legs build the
//! app with it, load `desktop/selftest/studio/index.html` in place of the Studio, and that page drives the real
//! vault commands through the webview's IPC: a write lands on disk, an edit made on disk reaches the page through
//! the watcher, a rename that only changes letter case, and a file sent to the OS trash. These two commands are
//! the "outside" the page cannot be: a file manager writing and reading the folder, and the end of the run.
//!
//! Run: see the `desktop build` steps in `.github/workflows/ci.yml` (`LATTICE_SELFTEST_SHOT` names the screenshot).

use std::time::Duration;

use crate::vault::{resolve_file, root_of, VaultState};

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

/// Read a file in the folder straight from disk, past the vault.
#[tauri::command]
pub async fn selftest_outside_read(state: tauri::State<'_, VaultState>, path: String) -> Result<String, String> {
    std::fs::read_to_string(resolve_file(&root_of(&state)?, &path)?).map_err(|e| e.to_string())
}

/// The page's verdict: print the log, take a screenshot of the screen, and exit 0 (passed) or 1.
#[tauri::command]
pub async fn selftest_done(app: tauri::AppHandle, ok: bool, log: String) -> Result<(), String> {
    println!("{log}");
    println!("selftest: {}", if ok { "PASSED" } else { "FAILED" });
    if let Ok(shot) = std::env::var("LATTICE_SELFTEST_SHOT") {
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
