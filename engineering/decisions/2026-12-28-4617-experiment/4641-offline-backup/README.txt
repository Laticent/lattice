Backup with the network cut, Chromium desktop, service worker on. Results on main 067761af1 (+ #4696's fix) and #4641 afa4c90ff:
online: downloads on both. Offline after one earlier online backup: downloads on both. Offline, first backup ever: "Backup failed: Failed to
fetch dynamically imported module .../workspace-backup.<hash>.js" on both. Logged as #4712.
Run: copy offbackup.spec.txt to docs/e2e/zz-offbackup.spec.ts, build:e2e both arms, then
ROOTS='{"main":"<dist>","branch":"<dist>"}' E2E_PREBUILT=1 npx playwright test zz-offbackup --project=desktop --trace off
