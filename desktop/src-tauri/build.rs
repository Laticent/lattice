fn main() {
    // Every app command is listed here, so none is callable until a capability grants it
    // (capabilities/default.json grants them to the main window only, on the app's own pages).
    // A command missing from this list fails the build of its handler, not at run time.
    let commands: &[&str] = &[
        "save_file",
        "open_pdf",
        "sign_in",
        "update_check",
        "update_install",
        "vault_open",
        "vault_list",
        "vault_read",
        "vault_write",
        "vault_move",
        "vault_delete",
        "vault_trash",
        "vault_stash",
        "vault_stash_read",
        "vault_stash_names",
        "vault_stash_drop",
        "vault_unstash",
        "vault_index_load",
        "vault_index_save",
        "vault_watch_next",
    ];
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(commands)))
        .expect("tauri-build failed");
}
