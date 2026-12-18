# Drive auth

**Signing in to Google Drive, and the isolated context that holds the token.** Slice 5 of
`engineering/decisions/2026-11-22-local-first-drive-storage.md` (§4.2, §9.2, rulings 9, 10 and 14; 9 and 14
as amended on 2026-12-11).

| File | What it is |
|---|---|
| `protocol.ts` | The token context's message API. No message returns the token. `adopt` names the expected account; `confirm` and `discard` close a mismatch and a late reply; `drive` makes one Drive call for sync (slice 6) and returns its status, four reply headers (`DRIVE_REPLY_HEADERS`) and body |
| `token-core.ts` | The token's one holder: `getAccessToken()` (the seam a later broker would replace), Drive calls, `about.get` for the name, photo and login hint, sign-out with a revoke |
| `token.worker.ts` | The dedicated worker that runs `TokenCore`: page script cannot read its memory |
| `client.ts` | The page's side: one lazily started worker, kept in a module closure, a promise per call |
| `gis.ts` | Google Identity Services' token client, loaded only when a storage surface opens; passes the kept email as `login_hint` |
| `account.ts` | The account store: `disconnected`, `connecting`, `connected`, `paused`, `mismatch`; connect, renew, disconnect, forget after 7 days |
| `account-store.ts` | What this browser keeps: `lattice:drive-account` (name, permission id, the email as login hint, `usedAt`) and `lattice:drive-photo` (a `data:` URL). `cleanName`, `cleanHint`, `FORGET_AFTER_MS`. No imports |
| `config.ts` | The owner's Google Web client ID (public by design). Its JavaScript origins are the owner's to set in Google's console |

**The flag.** The Library shows the account chip (`components/studio/AccountChip.tsx`) only when
`localStorage['lattice:drive']` is `on`. Sync (slice 6, `../drive-sync/README.md`) ships behind the same flag.

**Renewal: the quiet pause** (ruling 9, amended 2026-12-11). The token lasts about an hour. When it
lapses, nothing opens on its own: the chip reads "Sync paused · tap to resume". Only a storage action
the person takes calls `renew()`: the chip, and in slice 6 Resume, Sync now, Add from Drive and Review.
Opening the Library is not one; it only loads Google's script so the tap can open the window. The
renewal passes the kept email as `login_hint`, so Google's window opens and closes on its own (no
email kept: Google's chooser). Local saves never wait. A sign-in unused for 7 days (`usedAt`, set on
every successful sign-in) is forgotten on the next load or look. A different Google account asks
before anything uses it (ruling 10), and the worker itself refuses Drive work for it until the person
picks.

**What the worker is not.** It keeps the token out of globals, storage and late script, and it holds
the account rule. It is not a wall against script already running in the page (§9.2, as built); the
Studio CSP is: it names `https://accounts.google.com` in `script-src` and nowhere else
(`docs/scripts/csp.mjs`), so Google's script loads and `connect-src` stays strict; `www.googleapis.com` is link-only on
the page, which names it only in the scope string. **For slice 6:** "Synced" must come from the worker's `status()` (`valid`, `matches`)
and the engine's own poll, never from `account.phase`, which is the chip's view.

**Tests.** `token-core.test.ts` and `account.test.ts` run over the fake Drive server
(`../vault/fake-drive.test-helper.ts`, which takes a `setProfile` for the name and photo).
`docs/e2e/drive-auth.spec.ts` drives the real Studio on `desktop`, `webkit-phone` and `gecko` with a
stubbed Google Identity Services: the token worker's own requests reach the fake Drive through
Playwright's context routes on all three engines (measured 2026-12-11). A real Google sign-in is
UNVERIFIED until the owner runs one: the client ID is committed, but whether its JavaScript origins
include the page's origin is unconfirmed, and Google answers `origin_mismatch` if not.
