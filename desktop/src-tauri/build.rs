fn main() {
    // Every app command is listed here, so none is callable until a capability grants it
    // (capabilities/default.json grants them to the main window only, on the app's own pages).
    // A command missing from this list fails the build of its handler, not at run time.
    let mut commands: Vec<&str> = vec![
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
    // The vault self-test's own commands, in a `selftest` build only (src/selftest.rs); CI grants them through an
    // inline capability in TAURI_CONFIG, so no capability file names them.
    if std::env::var_os("CARGO_FEATURE_SELFTEST").is_some() {
        commands.extend(["selftest_outside_write", "selftest_outside_read", "selftest_done"]);
    }
    // The manifest takes a 'static list; a build script runs once, so leaking it is free.
    let commands: &'static [&'static str] = Box::leak(commands.into_boxed_slice());
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(commands)))
        .expect("tauri-build failed");
}
