//! The one-time move of the owner's desktop vault off the product's former name (#4223; the owner
//! chose it on 2026-12-25: question 5 "A, rename it once on launch" and question 2 "B, rename LFM
//! to FFM"). Nothing else in the app reads a former name, so without this move the vault folder,
//! its hidden Studio folder and the folder's index would be stranded under names no code opens.
//!
//! It runs at `vault_open`, before the folder is created or watched, and moves at most once:
//!   1. the default folder, `~/Documents/<Old>` → `~/Documents/Feybon` (not a `$FEYBON_VAULT_DIR`
//!      folder, which the person named themselves);
//!   2. the Studio's hidden folder inside it, `.<old>/` → `.feybon/`.
//!
//! When either moved, it also (in this order):
//!   3. carries the folder's index (`<app data>/vault-index-<folder key>.json`, keyed by the folder's
//!      path) to the new key, with every `.<old>/` vault path in it renamed, so no deck reads as
//!      deleted and re-added;
//!   4. deletes leftover temporary files (`.~<old>-tmp-*`, a write a crash cut short), which the
//!      listing would now show as files;
//!   5. renames a deck's former front-matter key (`OLD_KEY`) to `NEW_KEY` in `Decks/**/*.md`. The page's startup
//!      reconcile reads the changed file as an outside edit, so the deck's history takes it in.
//!
//! When the new name already exists beside the old one, the new one wins: the old folder is left
//! untouched and the move says so on stderr. Nothing moves on a later launch, so this is no
//! fallback: once moved, no former name is ever read again.
//!
//! A rename that fails stops the launch with the error. Opening on anyway would create an empty
//! new folder beside the old one, and from then on "both exist" would keep the empty one.
//!
//! THE OLD NAME. `OLD` below is the one place in the desktop app that spells it, and the rename
//! gate allowlists this file (`EXTRA_ALLOW_FILES`). S8 deletes this file, its `mod` line in
//! `lib.rs` and its two calls in `vault.rs`.

use std::fs;
use std::path::{Path, PathBuf};

use crate::vault::{folder_key, write_atomic};

/// The former product name, as the app spelled its folders.
const OLD: &str = "lattice";
/// The product name now.
const NEW: &str = "feybon";
/// The deck front-matter key under the former name.
const OLD_KEY: &str = "lfm";
/// The deck front-matter key now.
const NEW_KEY: &str = "ffm";

fn capitalized(s: &str) -> String {
    let mut c = s.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

/// Move the vault off the former name, once. `documents` is the parent of the default folder, or
/// `None` when `$FEYBON_VAULT_DIR` names the folder; `root` is the folder about to open; `data` is
/// the app's data folder. Returns what it did, one line each (also written to stderr), or the
/// error of a folder rename that failed.
pub fn move_once(documents: Option<&Path>, root: &Path, data: &Path) -> Result<Vec<String>, String> {
    let mut notes = Vec::new();
    let mut old_root_key = None;
    let mut moved = false;

    // 1. The default folder.
    if let Some(parent) = documents {
        let old_root = parent.join(capitalized(OLD));
        if old_root.is_dir() {
            if root.exists() {
                notes.push(format!("kept {}; left {} untouched (both exist)", root.display(), old_root.display()));
            } else {
                let key = fs::canonicalize(&old_root).map(|p| folder_key(&p)).ok();
                match fs::rename(&old_root, root) {
                    Ok(()) => {
                        old_root_key = key;
                        moved = true;
                        notes.push(format!("moved {} to {}", old_root.display(), root.display()));
                    }
                    Err(e) => return Err(failed(&notes, &old_root, e)),
                }
            }
        }
    }

    // 2. The hidden Studio folder.
    let old_hidden = root.join(format!(".{OLD}"));
    let new_hidden = root.join(format!(".{NEW}"));
    let mut hidden_moved = false;
    if old_hidden.is_dir() {
        if new_hidden.exists() {
            notes.push(format!("kept {}; left {} untouched (both exist)", new_hidden.display(), old_hidden.display()));
        } else {
            match fs::rename(&old_hidden, &new_hidden) {
                Ok(()) => {
                    hidden_moved = true;
                    moved = true;
                    notes.push(format!("moved {} to {}", old_hidden.display(), new_hidden.display()));
                }
                Err(e) => return Err(failed(&notes, &old_hidden, e)),
            }
        }
    }

    if moved {
        // 3. The folder's index.
        if let Ok(canonical) = fs::canonicalize(root) {
            let new_index = data.join(format!("vault-index-{}.json", folder_key(&canonical)));
            let from = match &old_root_key {
                Some(k) if !new_index.exists() => data.join(format!("vault-index-{k}.json")),
                _ => new_index.clone(),
            };
            if let Some(note) = carry_index(&from, &new_index, hidden_moved) {
                notes.push(note);
            }
        }
        // 4. Leftover temporary files.
        let removed = remove_old_temporaries(root);
        if removed > 0 {
            notes.push(format!("deleted {removed} leftover temporary file(s)"));
        }
        // 5. The former front-matter key, renamed in the decks.
        let renamed = rename_front_matter_key(&root.join("Decks"));
        if renamed > 0 {
            notes.push(format!("renamed {OLD_KEY}: to {NEW_KEY}: in {renamed} deck(s)"));
        }
    }

    for n in &notes {
        eprintln!("{NEW}: {n}");
    }
    Ok(notes)
}

/// Log what moved before a rename failed, and word the error that stops the launch.
fn failed(notes: &[String], from: &Path, e: std::io::Error) -> String {
    for n in notes {
        eprintln!("{NEW}: {n}");
    }
    let msg = format!("could not move {} to the new name: {e}", from.display());
    eprintln!("{NEW}: {msg}");
    msg
}

/// Write the index at `from` to `to`, its `.<old>/` paths renamed when `rename_paths`, and delete
/// `from` when it is another file. Nothing to carry (no index yet) is not an error.
fn carry_index(from: &Path, to: &Path, rename_paths: bool) -> Option<String> {
    let text = fs::read_to_string(from).ok()?;
    let out = if rename_paths {
        match serde_json::from_str::<serde_json::Value>(&text) {
            Ok(mut v) => {
                rename_vault_paths(&mut v);
                serde_json::to_string(&v).ok()?
            }
            Err(e) => return Some(format!("left the index as it was: {} does not parse ({e})", from.display())),
        }
    } else {
        text
    };
    if let Err(e) = write_atomic(to, out.as_bytes()) {
        return Some(format!("could not write {}: {e}", to.display()));
    }
    if from != to {
        let _ = fs::remove_file(from);
    }
    Some(format!("carried the index to {}", to.display()))
}

/// Rename every string, key or value, that is a vault path under `.<old>/`.
fn rename_vault_paths(v: &mut serde_json::Value) {
    let from = format!(".{OLD}/");
    let to = format!(".{NEW}/");
    let fix = |s: &str| s.strip_prefix(from.as_str()).map(|rest| format!("{to}{rest}"));
    match v {
        serde_json::Value::String(s) => {
            if let Some(n) = fix(s) {
                *s = n;
            }
        }
        serde_json::Value::Array(a) => a.iter_mut().for_each(rename_vault_paths),
        serde_json::Value::Object(o) => {
            let entries = std::mem::take(o);
            for (k, mut val) in entries {
                rename_vault_paths(&mut val);
                o.insert(fix(&k).unwrap_or(k), val);
            }
        }
        _ => {}
    }
}

/// Every file under `dir`, without following a link.
fn files_under(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        let Ok(entries) = fs::read_dir(&d) else { continue };
        for e in entries.flatten() {
            let Ok(t) = e.file_type() else { continue };
            if t.is_dir() {
                stack.push(e.path());
            } else if t.is_file() {
                out.push(e.path());
            }
        }
    }
    out
}

fn remove_old_temporaries(root: &Path) -> usize {
    let prefix = format!(".~{OLD}-tmp-");
    files_under(root)
        .into_iter()
        .filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(&prefix)))
        .filter(|p| fs::remove_file(p).is_ok())
        .count()
}

fn rename_front_matter_key(decks: &Path) -> usize {
    files_under(decks)
        .into_iter()
        .filter(|p| p.extension().is_some_and(|x| x == "md"))
        .filter(|p| {
            let Ok(text) = fs::read_to_string(p) else { return false };
            match renamed_front_matter(&text) {
                Some(out) => write_atomic(p, out.as_bytes()).is_ok(),
                None => false,
            }
        })
        .count()
}

/// The deck with its front matter's `OLD_KEY` line renamed to `NEW_KEY`, or `None` when it has none.
/// Only the front matter (the `---` block the file opens with) is read; the body is the author's.
fn renamed_front_matter(text: &str) -> Option<String> {
    let bom = if text.starts_with('\u{feff}') { "\u{feff}" } else { "" };
    let body = &text[bom.len()..];
    let mut lines = body.split_inclusive('\n');
    let first = lines.next()?;
    if first.trim_end_matches(['\r', '\n']) != "---" {
        return None;
    }
    let mut out = String::with_capacity(text.len());
    out.push_str(bom);
    out.push_str(first);
    let mut changed = false;
    let mut closed = false;
    for line in lines.by_ref() {
        if line.trim_end_matches(['\r', '\n']) == "---" {
            out.push_str(line);
            closed = true;
            break;
        }
        match line.strip_prefix(OLD_KEY).and_then(|r| r.strip_prefix(':')) {
            Some(rest) => {
                out.push_str(NEW_KEY);
                out.push(':');
                out.push_str(rest);
                changed = true;
            }
            None => out.push_str(line),
        }
    }
    if !closed || !changed {
        return None;
    }
    lines.for_each(|l| out.push_str(l));
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static SEQ: AtomicU64 = AtomicU64::new(0);

    /// A fresh folder under the system temp folder, removed on drop.
    struct Dir(PathBuf);
    impl Dir {
        fn new(tag: &str) -> Dir {
            let n = SEQ.fetch_add(1, Ordering::Relaxed);
            let p = std::env::temp_dir().join(format!("{NEW}-name-move-test-{}-{tag}-{n}", std::process::id()));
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

    /// A test text with `@k` standing for the former front-matter key.
    fn old(s: &str) -> String {
        s.replace("@k", OLD_KEY)
    }

    fn put(path: &Path, bytes: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    /// A vault as the app left it under the former name: the default folder, its hidden folder,
    /// a deck with the former key, a cut-short temporary file and the folder's index.
    struct OldVault {
        docs: Dir,
        data: Dir,
        old_root: PathBuf,
        new_root: PathBuf,
    }
    fn old_vault(tag: &str) -> OldVault {
        let docs = Dir::new(&format!("{tag}-docs"));
        let data = Dir::new(&format!("{tag}-data"));
        let old_root = docs.0.join(capitalized(OLD));
        let new_root = docs.0.join(capitalized(NEW));
        put(&old_root.join("Decks/q3.md"), &old("---\r\ntitle: Q3\r\n@k: 1.0\r\n---\r\n\r\n@k: stays in the body\r\n"));
        put(&old_root.join(format!(".{OLD}/decks/q3/head.json")), "{\"seq\":4}");
        put(&old_root.join(format!(".{OLD}/decks/q3/updates/d-1.yjsu")), "u");
        put(&old_root.join(format!("Decks/.~{OLD}-tmp-1-2-q4.md")), "half");
        let key = folder_key(&fs::canonicalize(&old_root).unwrap());
        let index = format!(
            "{{\"v\":1,\"records\":[{{\"path\":\".{OLD}/decks/q3/head.json\"}},{{\"path\":\"Decks/q3.md\"}}],\"disk\":{{\".{OLD}/decks/q3/head.json\":{{\"sha\":\"a\"}}}}}}"
        );
        put(&data.0.join(format!("vault-index-{key}.json")), &index);
        OldVault { docs, data, old_root, new_root }
    }

    #[test]
    fn the_old_vault_moves_whole_to_the_new_names() {
        let v = old_vault("whole");
        let notes = move_once(Some(&v.docs.0), &v.new_root, &v.data.0).unwrap();
        assert!(!notes.is_empty());

        // The folder and its hidden folder carry the new names, every file inside them.
        assert!(!v.old_root.exists());
        assert_eq!(fs::read_to_string(v.new_root.join(".feybon/decks/q3/head.json")).unwrap(), "{\"seq\":4}");
        assert_eq!(fs::read_to_string(v.new_root.join(".feybon/decks/q3/updates/d-1.yjsu")).unwrap(), "u");
        assert!(!v.new_root.join(format!(".{OLD}")).exists());

        // The index is under the new folder's key, with its vault paths renamed, and the old one is gone.
        let key = folder_key(&fs::canonicalize(&v.new_root).unwrap());
        let index = fs::read_to_string(v.data.0.join(format!("vault-index-{key}.json"))).unwrap();
        assert!(index.contains("\".feybon/decks/q3/head.json\""), "{index}");
        assert!(!index.contains(&format!(".{OLD}/")), "{index}");
        assert_eq!(fs::read_dir(&v.data.0).unwrap().count(), 1);

        // The front matter says ffm:, the body is the author's, the line endings hold.
        let deck = fs::read_to_string(v.new_root.join("Decks/q3.md")).unwrap();
        assert_eq!(deck, old("---\r\ntitle: Q3\r\nffm: 1.0\r\n---\r\n\r\n@k: stays in the body\r\n"));

        // The cut-short write is gone.
        assert!(!v.new_root.join(format!("Decks/.~{OLD}-tmp-1-2-q4.md")).exists());
    }

    #[test]
    fn when_both_names_exist_the_new_folder_wins_and_the_old_one_is_left_alone() {
        let v = old_vault("both");
        put(&v.new_root.join("Decks/new.md"), &old("---\n@k: 1.0\n---\n"));
        let notes = move_once(Some(&v.docs.0), &v.new_root, &v.data.0).unwrap();
        assert_eq!(notes.len(), 1, "{notes:?}");
        assert!(notes[0].contains("(both exist)") && notes[0].starts_with("kept "), "{notes:?}");
        assert!(v.old_root.join("Decks/q3.md").exists());
        assert!(v.old_root.join(format!(".{OLD}/decks/q3/head.json")).exists());
        // Nothing moved, so nothing in the new folder was touched either.
        assert_eq!(fs::read_to_string(v.new_root.join("Decks/new.md")).unwrap(), old("---\n@k: 1.0\n---\n"));
    }

    #[test]
    fn a_folder_the_person_named_moves_only_its_hidden_folder() {
        let v = old_vault("named");
        // $FEYBON_VAULT_DIR names the old folder itself: it keeps its name, its hidden folder moves.
        move_once(None, &v.old_root, &v.data.0).unwrap();
        assert!(v.old_root.join(".feybon/decks/q3/head.json").exists());
        assert!(!v.old_root.join(format!(".{OLD}")).exists());
        let key = folder_key(&fs::canonicalize(&v.old_root).unwrap());
        let index = fs::read_to_string(v.data.0.join(format!("vault-index-{key}.json"))).unwrap();
        assert!(index.contains("\".feybon/decks/q3/head.json\"") && !index.contains(&format!(".{OLD}/")), "{index}");
    }

    #[test]
    fn a_second_launch_moves_nothing() {
        let v = old_vault("twice");
        assert!(!move_once(Some(&v.docs.0), &v.new_root, &v.data.0).unwrap().is_empty());
        // A deck written after the move keeps what it says: the move ran once, and is no fallback.
        put(&v.new_root.join("Decks/later.md"), &old("---\n@k: 1.0\n---\n"));
        assert!(move_once(Some(&v.docs.0), &v.new_root, &v.data.0).unwrap().is_empty());
        assert_eq!(fs::read_to_string(v.new_root.join("Decks/later.md")).unwrap(), old("---\n@k: 1.0\n---\n"));
    }

    #[test]
    fn a_rename_that_fails_stops_the_launch_and_leaves_the_old_vault_whole() {
        let v = old_vault("fails");
        // A target whose parent folder is missing: the rename fails, as a locked folder would.
        let unreachable = v.docs.0.join("missing").join(capitalized(NEW));
        let err = move_once(Some(&v.docs.0), &unreachable, &v.data.0).unwrap_err();
        assert!(err.starts_with("could not move "), "{err}");
        assert!(!unreachable.exists());
        assert!(v.old_root.join("Decks/q3.md").exists());
        assert!(v.old_root.join(format!(".{OLD}/decks/q3/head.json")).exists());
    }

    #[test]
    fn only_the_front_matter_line_is_renamed() {
        assert_eq!(renamed_front_matter(&old("---\n@k: 1.0\n---\n@k: x\n")).as_deref(), Some(old("---\nffm: 1.0\n---\n@k: x\n").as_str()));
        assert_eq!(renamed_front_matter(&old("\u{feff}---\n@k: 1.0\n---\n")).as_deref(), Some("\u{feff}---\nffm: 1.0\n---\n"));
        assert_eq!(renamed_front_matter(&old("# No front matter\n@k: 1.0\n")), None);
        assert_eq!(renamed_front_matter(&old("---\ntitle: open\n@k: 1.0\n")), None);
        assert_eq!(renamed_front_matter(&old("---\n@kx: 1\n---\n")).as_deref(), None);
    }
}
