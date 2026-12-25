//! The desktop vault's file-system commands (vault slice 10a; design:
//! engineering/decisions/2026-11-22-local-first-drive-storage.md §6.1, §6.2).
//!
//! THE FOLDER IS THE TRUTH. A deck is a real `.md` file under the vault folder
//! (`~/Documents/Feybon/` by default), and a file a person edits in their file manager
//! is a vault write. The page (`docs/src/lib/vault/desktop.ts`) keeps every vault rule:
//! ids, revisions, the journal, the Trash. This file only moves bytes, and refuses any
//! path that would leave the folder.
//!
//! Three places on disk:
//!   - the vault folder: the person's files, at their vault paths;
//!   - `<app data>/vault-trash/<sha256>`: the bytes of a file removed in the Studio, kept
//!     7 days so the Studio's Trash can restore it, then handed to the OS trash;
//!   - `<app data>/vault-index-<folder key>.json`: the page's index (records, journal, ids),
//!     one per folder.
//!
//! Paths cross the IPC boundary as vault paths (`Decks/Q3.md`). `resolve` is the only
//! way a vault path becomes a file-system path.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};

use percent_encoding::percent_decode_str;
use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::Manager;

/// The header `desktop.ts` puts the vault path in when the body is raw bytes.
const PATH_HEADER: &str = "x-feybon-path";
/// Present on a write that must not replace a file (one the page does not know).
const NEW_HEADER: &str = "x-feybon-new";
/// Every temporary file starts with this, so the listing and the watcher skip it.
pub const TMP_PREFIX: &str = ".~feybon-tmp-";
/// The folder under the person's Documents folder.
const FOLDER_NAME: &str = "Feybon";
/// Overrides the folder (tests, and a person who keeps it elsewhere until the picker ships).
const ROOT_ENV: &str = "FEYBON_VAULT_DIR";
/// How long the watcher waits for a burst of events to settle before it answers.
const WATCH_SETTLE: Duration = Duration::from_millis(150);

// ---------------------------------------------------------------------------------------
// Confinement
// ---------------------------------------------------------------------------------------

/// Resolve vault path `rel` under `root`, or refuse it.
///
/// Refused: an absolute path, a drive or UNC prefix, a `\`, a NUL, an empty, `.` or `..`
/// segment, and any path that passes through a symbolic link, since a link inside the
/// folder can point anywhere. `''` is the root itself.
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let refuse = |why: &str| Err(format!("vault: refused path {rel:?}: {why}"));
    if rel.contains('\0') || rel.contains('\\') || rel.contains(':') {
        return refuse("it holds a character no vault path holds");
    }
    let mut out = root.to_path_buf();
    if rel.is_empty() {
        return Ok(out);
    }
    for seg in rel.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return refuse("an empty, '.' or '..' segment");
        }
        // Names Windows cannot hold, refused on every platform so a folder moves between them:
        // a device name (`CON`, `nul.md`) and a name ending in a dot or a space.
        if seg.ends_with('.') || seg.ends_with(' ') || is_device_name(seg) {
            return refuse("a name Windows cannot hold");
        }
        // A segment is one plain name: nothing Path would read as a root or a prefix.
        let mut comps = Path::new(seg).components();
        if !matches!((comps.next(), comps.next()), (Some(Component::Normal(_)), None)) {
            return refuse("a segment that is not a plain name");
        }
        out.push(seg);
        // Links: refused wherever they sit, even one that points back inside.
        match fs::symlink_metadata(&out) {
            Ok(meta) if meta.file_type().is_symlink() => return refuse("it passes through a symbolic link"),
            _ => {}
        }
    }
    Ok(out)
}

/// `CON`, `PRN`, `AUX`, `NUL`, `COM1`-`COM9`, `LPT1`-`LPT9`, with or without an extension.
fn is_device_name(seg: &str) -> bool {
    let stem = seg.split('.').next().unwrap_or("").to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.as_bytes()[3].is_ascii_digit()
            && stem.as_bytes()[3] != b'0')
}

/// `resolve` for a command that acts on one file: the folder itself (`''`) is refused, so no
/// command can write, move or stash the whole folder.
pub fn resolve_file(root: &Path, rel: &str) -> Result<PathBuf, String> {
    if rel.is_empty() {
        return Err("vault: refused path \"\": the folder itself is not a file".into());
    }
    resolve(root, rel)
}

/// Files the Studio keeps for itself (a deck's doc files, its stamp, backups) live under
/// `.feybon/`. Only those may be erased; a person's own file always goes to the OS trash.
pub fn is_internal(rel: &str) -> bool {
    rel.starts_with(".feybon/")
}

// ---------------------------------------------------------------------------------------
// Atomic writes
// ---------------------------------------------------------------------------------------

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// A temporary sibling of `target`: same folder (so the rename stays on one file system),
/// a name no other writer picks, and the prefix the listing and the watcher skip.
fn tmp_sibling(target: &Path) -> PathBuf {
    let n = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    // At most 100 bytes of the name, so the prefix never pushes it past a file system's
    // 255-byte limit.
    let mut name = target.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    if name.len() > 100 {
        let mut cut = 100;
        while !name.is_char_boundary(cut) {
            cut -= 1;
        }
        name.truncate(cut);
    }
    target.with_file_name(format!("{TMP_PREFIX}{}-{n}-{name}", std::process::id()))
}

/// Write `target` all at once: `fill` writes a temporary sibling, which is flushed to disk
/// and only then renamed over the target. A crash, or a `fill` that fails part way, leaves
/// the old file whole; the temporary file is removed on failure.
pub fn write_atomic_with(target: &Path, fill: impl FnOnce(&mut File) -> io::Result<()>) -> io::Result<()> {
    let dir = target.parent().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no parent folder"))?;
    fs::create_dir_all(dir)?;
    let tmp = tmp_sibling(target);
    let result = (|| {
        let mut f = OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        fill(&mut f)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, target)?;
        sync_dir(dir);
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

pub fn write_atomic(target: &Path, bytes: &[u8]) -> io::Result<()> {
    write_atomic_with(target, |f| f.write_all(bytes))
}

/// Make a rename durable: on Unix the folder's own entry is flushed too. Best effort.
fn sync_dir(dir: &Path) {
    #[cfg(unix)]
    if let Ok(d) = File::open(dir) {
        let _ = d.sync_all();
    }
    #[cfg(not(unix))]
    let _ = dir;
}

/// Move a file; across file systems (the app's data folder on another disk) by copy, flush
/// and delete, so the target is always whole.
fn move_across(from: &Path, to: &Path) -> io::Result<()> {
    if let Some(dir) = to.parent() {
        fs::create_dir_all(dir)?;
    }
    match fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(_) => {
            let bytes = fs::read(from)?;
            write_atomic(to, &bytes)?;
            fs::remove_file(from)
        }
    }
}

// ---------------------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------------------

/// One file in the folder, as the page sees it. `mtime` is milliseconds since the epoch.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct FileStat {
    pub path: String,
    pub bytes: u64,
    pub mtime: f64,
}

fn mtime_ms(meta: &fs::Metadata) -> f64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

/// True for names the vault never lists: its own temporary files.
fn skipped(name: &str) -> bool {
    name.starts_with(TMP_PREFIX)
}

/// Every regular file under `dir` (relative to `root`), recursively, sorted by path. Links
/// are skipped, never followed. A `dir` that does not exist lists nothing.
pub fn list(root: &Path, dir: &str) -> Result<Vec<FileStat>, String> {
    let start = resolve(root, dir)?;
    let mut out = Vec::new();
    let mut stack = vec![(start, dir.to_string())];
    while let Some((abs, rel)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&abs) else { continue };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if skipped(&name) {
                continue;
            }
            let Ok(meta) = entry.path().symlink_metadata() else { continue };
            let child = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
            if meta.is_dir() {
                stack.push((entry.path(), child));
            } else if meta.is_file() {
                out.push(FileStat { path: child, bytes: meta.len(), mtime: mtime_ms(&meta) });
            }
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

fn stat(path: &Path, rel: &str) -> Result<FileStat, String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    Ok(FileStat { path: rel.to_string(), bytes: meta.len(), mtime: mtime_ms(&meta) })
}

// ---------------------------------------------------------------------------------------
// The stash: removed files, kept for the Studio's 7-day Trash
// ---------------------------------------------------------------------------------------

/// A stash name is a lowercase hex SHA-256, nothing else, so it can never name a path.
pub fn is_sha(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn stash_path(data: &Path, sha: &str) -> Result<PathBuf, String> {
    if !is_sha(sha) {
        return Err(format!("vault: {sha:?} is not a stash name"));
    }
    Ok(data.join("vault-trash").join(sha))
}

// ---------------------------------------------------------------------------------------
// The OS trash
// ---------------------------------------------------------------------------------------

/// Send a file to the OS trash. On macOS through NSFileManager, not Finder: Finder needs an
/// Automation permission prompt. A failure is returned, never turned into an unlink.
fn os_trash(path: &Path) -> Result<(), String> {
    #[allow(unused_mut)]
    let mut ctx = trash::TrashContext::default();
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        ctx.set_delete_method(DeleteMethod::NsFileManager);
    }
    ctx.delete(path).map_err(|e| format!("vault: could not move {} to the trash: {e}", path.display()))
}

// ---------------------------------------------------------------------------------------
// State and commands
//
// Every command is `async`, so Tauri runs it on a worker thread, never the main thread that
// draws the window: writes flush to disk, and a read can be a whole video.
// ---------------------------------------------------------------------------------------

/// The folder, its index file and its watcher, once `vault_open` has run.
#[derive(Default)]
pub struct VaultState {
    open: Mutex<Option<OpenVault>>,
}

struct OpenVault {
    root: PathBuf,
    /// `vault-index-<key>.json`: one index per folder, so a folder that moved, or one not
    /// mounted yet, never reads another folder's records as files deleted outside.
    key: String,
    changed: Changed,
    /// None when the OS refused a watcher (Linux's inotify watch limit): the vault still opens, and
    /// edits made outside the app arrive at the next open instead of live.
    _watcher: Option<notify::RecommendedWatcher>,
}

/// Which `vault_watch_next` call is the live one. A reloaded page leaves its last call
/// waiting; the new page's first call takes over, and the old one ends as superseded
/// rather than swallow a batch of changes no page will hear.
static WATCH_GEN: AtomicU64 = AtomicU64::new(0);

/// The sentinel the watcher records for an event that names no path (the OS dropped events):
/// the page lists the whole folder on every batch anyway.
const RESCAN: &str = "*";

pub(crate) fn root_of(state: &VaultState) -> Result<PathBuf, String> {
    state.open.lock().map_err(|e| e.to_string())?.as_ref().map(|o| o.root.clone()).ok_or_else(|| "vault: not open".into())
}

fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

fn index_file(app: &tauri::AppHandle, state: &VaultState) -> Result<PathBuf, String> {
    let key = state.open.lock().map_err(|e| e.to_string())?.as_ref().map(|o| o.key.clone()).ok_or("vault: not open")?;
    Ok(data_dir(app)?.join(format!("vault-index-{key}.json")))
}

/// FNV-1a, 64 bits, of the folder's path: a stable file name, not a security boundary.
pub fn folder_key(root: &Path) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in root.to_string_lossy().as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

fn path_header(request: &Request<'_>) -> Result<String, String> {
    request
        .headers()
        .get(PATH_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned())
        .ok_or_else(|| "vault: the request names no path".into())
}

fn raw_body<'a>(request: &'a Request<'_>) -> Result<&'a [u8], String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        _ => Err("vault: expected a raw byte body".into()),
    }
}

#[derive(Serialize)]
pub struct Opened {
    /// The folder, for the Studio to show where decks live.
    root: String,
}

/// Choose the folder, open it and start its watcher. The default, `~/Documents/Feybon`, is
/// created on first use. A folder named by `$FEYBON_VAULT_DIR` must exist already: creating
/// an empty one where a drive is not mounted would hide every deck.
#[tauri::command]
pub async fn vault_open(app: tauri::AppHandle, state: tauri::State<'_, VaultState>) -> Result<Opened, String> {
    let root = match std::env::var_os(ROOT_ENV) {
        Some(dir) if !dir.is_empty() => {
            let dir = PathBuf::from(dir);
            if !dir.is_dir() {
                return Err(format!("vault: {} is not a folder (is its drive connected?)", dir.display()));
            }
            crate::name_move::move_once(None, &dir, &data_dir(&app)?)?;
            dir
        }
        // A Linux desktop without XDG user folders names no Documents folder: `~/Documents`, as the
        // file managers create it.
        _ => {
            let documents = app
                .path()
                .document_dir()
                .or_else(|_| app.path().home_dir().map(|h| h.join("Documents")))
                .map_err(|e| e.to_string())?;
            let dir = documents.join(FOLDER_NAME);
            // Before the folder is created: the move needs to see that it does not exist yet.
            crate::name_move::move_once(Some(&documents), &dir, &data_dir(&app)?)?;
            fs::create_dir_all(dir.join("Decks")).map_err(|e| format!("vault: could not create {}: {e}", dir.display()))?;
            dir
        }
    };
    // The canonical spelling, so a link in the folder's own path (a Documents folder that
    // is a link) does not read as an escape.
    let root = fs::canonicalize(&root).map_err(|e| e.to_string())?;
    let mut slot = state.open.lock().map_err(|e| e.to_string())?;
    if slot.as_ref().map(|o| &o.root) != Some(&root) {
        // Watching from the open, before the page's first listing, so no edit falls between them.
        let changed = Changed::default();
        let watcher = start_watch(root.clone(), changed.clone()).map_err(|e| eprintln!("feybon: {e}; outside edits arrive at the next open")).ok();
        *slot = Some(OpenVault { key: folder_key(&root), root: root.clone(), changed, _watcher: watcher });
    }
    Ok(Opened { root: root.to_string_lossy().into_owned() })
}

#[tauri::command]
pub async fn vault_list(state: tauri::State<'_, VaultState>, dir: String) -> Result<Vec<FileStat>, String> {
    list(&root_of(&state)?, &dir)
}

/// The file's bytes, as a raw IPC body (no JSON number array).
#[tauri::command]
pub async fn vault_read(state: tauri::State<'_, VaultState>, path: String) -> Result<Response, String> {
    let abs = resolve_file(&root_of(&state)?, &path)?;
    fs::read(&abs).map(Response::new).map_err(|e| format!("vault: could not read {path}: {e}"))
}

/// Write the raw body to the path in the header, atomically. With `x-feybon-new: 1` the
/// path must hold no file yet (a file the page does not know is a person's, never
/// overwritten): refused as `exists`. Returns what is on disk now.
#[tauri::command]
pub async fn vault_write(state: tauri::State<'_, VaultState>, request: Request<'_>) -> Result<FileStat, String> {
    let path = path_header(&request)?;
    let abs = resolve_file(&root_of(&state)?, &path)?;
    if request.headers().get(NEW_HEADER).is_some() && abs.symlink_metadata().is_ok() {
        return Err(format!("vault: exists: {path}"));
    }
    write_atomic(&abs, raw_body(&request)?).map_err(|e| format!("vault: could not write {path}: {e}"))?;
    stat(&abs, &path)
}

/// Rename a file inside the folder. Refuses to replace a file at `to`, except the same file
/// renamed in letter case only on a file system that ignores case.
#[tauri::command]
pub async fn vault_move(state: tauri::State<'_, VaultState>, from: String, to: String) -> Result<FileStat, String> {
    let root = root_of(&state)?;
    let (src, dst) = (resolve_file(&root, &from)?, resolve_file(&root, &to)?);
    if dst.symlink_metadata().is_ok() && !same_file(&src, &dst) {
        return Err(format!("vault: exists: {to}"));
    }
    move_across(&src, &dst).map_err(|e| format!("vault: could not move {from}: {e}"))?;
    stat(&dst, &to)
}

/// True when two paths name one file (a case-only rename on macOS or Windows).
fn same_file(a: &Path, b: &Path) -> bool {
    matches!((fs::canonicalize(a), fs::canonicalize(b)), (Ok(x), Ok(y)) if x == y)
}

/// Erase a file the Studio keeps for its own bookkeeping (a deck's pending edits, rewritten
/// every few seconds), which must not fill the OS trash. Only under `.feybon/`: a person's
/// file goes to the OS trash (`vault_trash`). A missing file is not an error.
#[tauri::command]
pub async fn vault_delete(state: tauri::State<'_, VaultState>, path: String) -> Result<(), String> {
    delete_internal(&root_of(&state)?, &path)
}

pub fn delete_internal(root: &Path, path: &str) -> Result<(), String> {
    if !is_internal(path) {
        return Err(format!("vault: {path} is a person's file: it goes to the trash, never erased"));
    }
    let abs = resolve_file(root, path)?;
    match fs::remove_file(&abs) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(format!("vault: could not delete {path}: {e}")),
        _ => Ok(()),
    }
}

/// Send a file in the folder to the OS trash (a person's file the Studio drops for good). A
/// missing file is not an error.
#[tauri::command]
pub async fn vault_trash(state: tauri::State<'_, VaultState>, path: String) -> Result<(), String> {
    let abs = resolve_file(&root_of(&state)?, &path)?;
    if abs.symlink_metadata().is_err() {
        return Ok(());
    }
    os_trash(&abs)
}

/// Move a removed file out of the folder into the stash, under its SHA-256, for the Trash.
/// A file already gone from the folder (deleted outside the app) is not an error.
#[tauri::command]
pub async fn vault_stash(app: tauri::AppHandle, state: tauri::State<'_, VaultState>, path: String, sha: String) -> Result<(), String> {
    stash_file(&resolve_file(&root_of(&state)?, &path)?, &stash_path(&data_dir(&app)?, &sha)?)
}

pub fn stash_file(src: &Path, dst: &Path) -> Result<(), String> {
    if !src.exists() {
        return Ok(());
    }
    if dst.exists() {
        // The same bytes are kept already (two removed files with one content): the folder's
        // copy can go. Different bytes under that name would break the stash, so refuse.
        let same = fs::read(src).ok().zip(fs::read(dst).ok()).is_some_and(|(a, b)| a == b);
        if !same {
            return Err("vault: the file changed since the vault last read it".into());
        }
        return fs::remove_file(src).map_err(|e| e.to_string());
    }
    move_across(src, dst).map_err(|e| format!("vault: could not move {} to the Trash: {e}", src.display()))
}

/// A stashed file's bytes, raw.
#[tauri::command]
pub async fn vault_stash_read(app: tauri::AppHandle, sha: String) -> Result<Response, String> {
    let at = stash_path(&data_dir(&app)?, &sha)?;
    fs::read(at).map(Response::new).map_err(|e| format!("vault: no stashed file {sha}: {e}"))
}

/// Every stash name.
#[tauri::command]
pub async fn vault_stash_names(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let dir = data_dir(&app)?.join("vault-trash");
    let Ok(entries) = fs::read_dir(dir) else { return Ok(vec![]) };
    Ok(entries.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| is_sha(n)).collect())
}

/// Purge a stashed file after the Studio's 7 days: to the OS trash under its own file name
/// (`name`, the last segment of its vault path), so a person can still find it there. Never
/// an unlink: if the OS trash refuses, the file stays in the stash and the next purge tries
/// again.
#[tauri::command]
pub async fn vault_stash_drop(app: tauri::AppHandle, sha: String, name: String) -> Result<(), String> {
    let data = data_dir(&app)?;
    let at = stash_path(&data, &sha)?;
    if !at.exists() {
        return Ok(());
    }
    let name = if name.is_empty() || name.contains(['/', '\\', '\0']) || name == "." || name == ".." { sha.clone() } else { name };
    let out = data.join("vault-trash-out").join(&sha);
    fs::create_dir_all(&out).map_err(|e| e.to_string())?;
    let named = out.join(&name);
    fs::rename(&at, &named).map_err(|e| e.to_string())?;
    let result = os_trash(&named);
    if result.is_err() {
        let _ = fs::rename(&named, &at);
    }
    let _ = fs::remove_dir(&out);
    result
}

/// Copy a stashed file back into the folder at `path` (a Trash restore), atomically. Refused
/// when a file is already there.
#[tauri::command]
pub async fn vault_unstash(app: tauri::AppHandle, state: tauri::State<'_, VaultState>, sha: String, path: String) -> Result<FileStat, String> {
    let bytes = fs::read(stash_path(&data_dir(&app)?, &sha)?).map_err(|e| e.to_string())?;
    let abs = resolve_file(&root_of(&state)?, &path)?;
    if abs.symlink_metadata().is_ok() {
        return Err(format!("vault: exists: {path}"));
    }
    write_atomic(&abs, &bytes).map_err(|e| e.to_string())?;
    stat(&abs, &path)
}

/// This folder's index, or null on its first run.
#[tauri::command]
pub async fn vault_index_load(app: tauri::AppHandle, state: tauri::State<'_, VaultState>) -> Result<Option<String>, String> {
    match fs::read_to_string(index_file(&app, &state)?) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Save this folder's index (the raw body), atomically.
#[tauri::command]
pub async fn vault_index_save(app: tauri::AppHandle, state: tauri::State<'_, VaultState>, request: Request<'_>) -> Result<(), String> {
    write_atomic(&index_file(&app, &state)?, raw_body(&request)?).map_err(|e| e.to_string())
}

/// The vault paths changed on disk since the last call, waiting until there is at least
/// one. The page calls it in a loop.
#[tauri::command]
pub async fn vault_watch_next(state: tauri::State<'_, VaultState>) -> Result<Vec<String>, String> {
    let changed = {
        let slot = state.open.lock().map_err(|e| e.to_string())?;
        let open = slot.as_ref().ok_or("vault: not open")?;
        if open._watcher.is_none() {
            // The page stops listening on this answer rather than retry a watcher the OS refused.
            return Err("vault: superseded: the folder has no watcher".into());
        }
        open.changed.clone()
    };
    let mine = WATCH_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    changed.1.notify_waiters();
    let superseded = || WATCH_GEN.load(Ordering::SeqCst) != mine;
    loop {
        // Registered before the checks, so a change that lands between them still wakes us.
        let notified = changed.1.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        if superseded() {
            return Err("vault: superseded".into());
        }
        if !changed.0.lock().map_err(|e| e.to_string())?.is_empty() {
            // A save is several events (create the temporary file, write, rename): let the
            // burst settle and answer once.
            tokio::time::sleep(WATCH_SETTLE).await;
            if superseded() {
                return Err("vault: superseded".into());
            }
            let mut set = changed.0.lock().map_err(|e| e.to_string())?;
            return Ok(std::mem::take(&mut *set).into_iter().collect());
        }
        notified.await;
    }
}

type Changed = Arc<(Mutex<std::collections::BTreeSet<String>>, tokio::sync::Notify)>;

fn start_watch(root: PathBuf, changed: Changed) -> Result<notify::RecommendedWatcher, String> {
    use notify::{RecursiveMode, Watcher};
    let sink = changed;
    let base = root.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let mut any = false;
        if let Ok(mut set) = sink.0.lock() {
            match res {
                Ok(event) if !event.paths.is_empty() => {
                    for p in event.paths {
                        if let Some(rel) = relative_vault_path(&base, &p) {
                            any |= set.insert(rel);
                        }
                    }
                }
                // No path (events were dropped) or an error: ask the page to list everything.
                _ => any |= set.insert(RESCAN.into()),
            }
        }
        if any {
            sink.1.notify_waiters();
        }
    })
    .map_err(|e| e.to_string())?;
    watcher.watch(&root, RecursiveMode::Recursive).map_err(|e| format!("vault: could not watch the folder: {e}"))?;
    Ok(watcher)
}

/// `abs` as a vault path under `root`, or None for the root itself, a path outside it, or
/// one of the vault's temporary files.
pub fn relative_vault_path(root: &Path, abs: &Path) -> Option<String> {
    let rel = abs.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for c in rel.components() {
        let Component::Normal(s) = c else { return None };
        let s = s.to_string_lossy();
        if skipped(&s) {
            return None;
        }
        parts.push(s.into_owned());
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh folder under the system temp folder, removed on drop.
    struct Dir(PathBuf);
    impl Dir {
        fn new(tag: &str) -> Dir {
            let n = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
            let p = std::env::temp_dir().join(format!("feybon-vault-test-{}-{tag}-{n}", std::process::id()));
            let _ = fs::remove_dir_all(&p);
            fs::create_dir_all(&p).unwrap();
            Dir(fs::canonicalize(&p).unwrap())
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_plain_vault_path_resolves_under_the_folder() {
        let d = Dir::new("ok");
        assert_eq!(resolve(&d.0, "Decks/Q3 review.md").unwrap(), d.0.join("Decks").join("Q3 review.md"));
        assert_eq!(resolve(&d.0, "").unwrap(), d.0);
        assert_eq!(resolve(&d.0, ".feybon/decks/a/head.json").unwrap(), d.0.join(".feybon/decks/a/head.json"));
    }

    #[test]
    fn every_path_that_escapes_the_folder_is_refused() {
        let d = Dir::new("escape");
        for bad in ["../x.md", "Decks/../../x.md", "/etc/passwd", "Decks//x.md", "./x.md", "Decks/.", "C:/x.md", "C:x.md", "..\\x.md", "Decks\\..\\..\\x", "a\0b", "Decks/"] {
            assert!(resolve(&d.0, bad).is_err(), "{bad:?} should be refused");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_symbolic_link_inside_the_folder_is_refused_wherever_it_points() {
        let d = Dir::new("link");
        let outside = Dir::new("outside");
        std::os::unix::fs::symlink(&outside.0, d.0.join("Decks")).unwrap();
        assert!(resolve(&d.0, "Decks/x.md").is_err(), "a path through a linked folder escapes");
        fs::write(outside.0.join("secret.txt"), "s").unwrap();
        std::os::unix::fs::symlink(outside.0.join("secret.txt"), d.0.join("note.md")).unwrap();
        assert!(resolve(&d.0, "note.md").is_err(), "a linked file escapes");
        // The listing never follows a link either.
        assert!(list(&d.0, "").unwrap().is_empty());
    }

    #[test]
    fn a_write_replaces_the_file_whole_and_leaves_no_temporary_file() {
        let d = Dir::new("write");
        let target = d.0.join("Decks").join("a.md");
        write_atomic(&target, b"one").unwrap();
        write_atomic(&target, b"two").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"two");
        let names: Vec<_> = fs::read_dir(d.0.join("Decks")).unwrap().flatten().map(|e| e.file_name()).collect();
        assert_eq!(names.len(), 1, "only the target remains: {names:?}");
    }

    #[test]
    fn a_write_that_fails_part_way_leaves_the_old_file_whole() {
        let d = Dir::new("torn");
        let target = d.0.join("a.md");
        write_atomic(&target, b"the old deck").unwrap();
        let err = write_atomic_with(&target, |f| {
            f.write_all(b"the new de")?;
            Err(io::Error::other("the disk filled"))
        });
        assert!(err.is_err());
        assert_eq!(fs::read(&target).unwrap(), b"the old deck");
        assert_eq!(fs::read_dir(&d.0).unwrap().count(), 1, "the temporary file is gone");
    }

    #[test]
    fn the_listing_skips_temporary_files_and_sorts_by_path() {
        let d = Dir::new("list");
        write_atomic(&d.0.join("Decks/b.md"), b"b").unwrap();
        write_atomic(&d.0.join("Decks/a.md"), b"aa").unwrap();
        write_atomic(&d.0.join(".feybon/decks/x/head.json"), b"{}").unwrap();
        fs::write(d.0.join("Decks").join(format!("{TMP_PREFIX}1-1-c.md")), b"half").unwrap();
        let got: Vec<_> = list(&d.0, "").unwrap().into_iter().map(|f| (f.path, f.bytes)).collect();
        assert_eq!(got, vec![(".feybon/decks/x/head.json".into(), 2), ("Decks/a.md".into(), 2), ("Decks/b.md".into(), 1)]);
        assert_eq!(list(&d.0, "Decks").unwrap().len(), 2);
        assert!(list(&d.0, "Nothing").unwrap().is_empty());
    }

    #[test]
    fn a_stash_name_is_a_sha256_and_nothing_else() {
        assert!(is_sha(&"a".repeat(64)));
        for bad in ["", "../x", &"A".repeat(64), &"a".repeat(63), &format!("{}/", "a".repeat(63))] {
            assert!(!is_sha(bad), "{bad:?}");
            assert!(stash_path(Path::new("/data"), bad).is_err());
        }
    }

    #[test]
    fn the_watcher_names_vault_paths_and_skips_temporary_files() {
        let root = Path::new("/home/a/Documents/Feybon");
        assert_eq!(relative_vault_path(root, &root.join("Decks/a.md")).as_deref(), Some("Decks/a.md"));
        assert_eq!(relative_vault_path(root, root), None);
        assert_eq!(relative_vault_path(root, Path::new("/etc/passwd")), None);
        assert_eq!(relative_vault_path(root, &root.join(format!("Decks/{TMP_PREFIX}1-2-a.md"))), None);
    }

    #[test]
    fn names_windows_cannot_hold_are_refused_on_every_platform() {
        let d = Dir::new("win");
        for bad in ["CON", "nul.md", "Decks/COM1.txt", "Decks/lpt9", "Decks/a.", "Decks/a "] {
            assert!(resolve(&d.0, bad).is_err(), "{bad:?} should be refused");
        }
        for ok in ["Decks/CONSOLE.md", "Decks/COM0.md", "Decks/com10.md", "Decks/a.md"] {
            assert!(resolve(&d.0, ok).is_ok(), "{ok:?} should resolve");
        }
    }

    #[test]
    fn no_file_command_can_act_on_the_folder_itself() {
        let d = Dir::new("root");
        assert!(resolve_file(&d.0, "").is_err());
        assert!(resolve(&d.0, "").is_ok(), "the listing still takes ''");
    }

    #[test]
    fn only_the_studio_s_own_files_can_be_erased() {
        let d = Dir::new("erase");
        write_atomic(&d.0.join("Decks/a.md"), b"a person's deck").unwrap();
        write_atomic(&d.0.join(".feybon/decks/a/pending/x.yjsu"), b"p").unwrap();
        assert!(delete_internal(&d.0, "Decks/a.md").is_err(), "a person's file is never erased");
        assert!(d.0.join("Decks/a.md").exists());
        delete_internal(&d.0, ".feybon/decks/a/pending/x.yjsu").unwrap();
        assert!(!d.0.join(".feybon/decks/a/pending/x.yjsu").exists());
        delete_internal(&d.0, ".feybon/decks/a/pending/x.yjsu").unwrap(); // already gone: fine
        assert!(delete_internal(&d.0, ".feybonx/a").is_err());
    }

    #[test]
    fn the_stash_never_holds_other_bytes_under_a_name() {
        let d = Dir::new("stash");
        let sha = "a".repeat(64);
        let dst = d.0.join("trash").join(&sha);
        write_atomic(&d.0.join("one.md"), b"same").unwrap();
        write_atomic(&d.0.join("two.md"), b"same").unwrap();
        write_atomic(&d.0.join("three.md"), b"edited outside").unwrap();
        stash_file(&d.0.join("one.md"), &dst).unwrap();
        stash_file(&d.0.join("two.md"), &dst).unwrap();
        assert!(!d.0.join("two.md").exists(), "the same bytes are kept once");
        assert!(stash_file(&d.0.join("three.md"), &dst).is_err());
        assert_eq!(fs::read(d.0.join("three.md")).unwrap(), b"edited outside", "a file with other bytes is left alone");
        assert_eq!(fs::read(&dst).unwrap(), b"same");
    }

    #[test]
    fn a_long_name_keeps_its_temporary_file_under_255_bytes() {
        let long = format!("Decks/{}.md", "é".repeat(120));
        let tmp = tmp_sibling(Path::new(&long));
        assert!(tmp.file_name().unwrap().len() < 200, "{}", tmp.file_name().unwrap().len());
    }

    #[test]
    fn each_folder_has_its_own_index_file() {
        assert_eq!(folder_key(Path::new("/a/Feybon")), folder_key(Path::new("/a/Feybon")));
        assert_ne!(folder_key(Path::new("/a/Feybon")), folder_key(Path::new("/b/Feybon")));
    }
}
