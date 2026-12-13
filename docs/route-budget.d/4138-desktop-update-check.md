studio: +100

The desktop app's update check: one effect in StudioShell that, inside the desktop app only,
loads `lib/desktop-update.js` on demand 8 s after launch (plan #4024 slice D2, which approved
studio +1024 for the update prompt's loader). The prompt itself is a lazy chunk. The effect reads
the Tauri global directly instead of importing `lib/host.js`, which had added 120 B gz to the
eager bundle (first CI run on #4138: +172 in total). With that change CI measured +97 (StudioIsland, the effect and its dynamic-import stub); +100 covers it.
