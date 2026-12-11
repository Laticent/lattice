# Drive auth

**Signing in to Google Drive, and the isolated context that holds the token.** Slice 5 of
`engineering/decisions/2026-11-22-local-first-drive-storage.md` (§4.2, §9.2, rulings 9, 10 and 14).

| File | What it is |
|---|---|
| `protocol.ts` | The token context's message API. No message returns the token |
| `token-core.ts` | The token's one holder: `getAccessToken()` (the seam slice 9's broker replaces), Drive calls, `about.get` for the name and photo, sign-out with a revoke |
| `token.worker.ts` | The dedicated worker that runs `TokenCore`: page script cannot read its memory |
| `client.ts` | The page's side: one lazily started worker, kept in a module closure, a promise per call |
| `gis.ts` | Google Identity Services' token client, loaded only when a storage surface opens |
| `account.ts` | The account store: `disconnected`, `connecting`, `connected`, `paused`, `mismatch`; connect, renew, disconnect |
| `account-store.ts` | What this browser keeps (`lattice:drive-account`): name, photo as a `data:` URL, permission id. No imports |
| `config.ts` | The client ID; on localhost only, `localStorage['lattice:drive-client-id']` stands in until one is committed |

**The flag.** The Library shows the account chip (`components/studio/AccountChip.tsx`) only when
`localStorage['lattice:drive']` is `on`. Sync (slice 6) ships behind the same flag.

**Renewal.** The token lasts about an hour. Only a storage click renews it (ruling 9): the chip, or
opening the Library, which renews only when Google's script is already loaded, so a window never opens
late. A different Google account asks before anything uses it (ruling 10).

**Tests.** `token-core.test.ts` and `account.test.ts` run over the fake Drive server
(`../vault/fake-drive.test-helper.ts`, which takes a `setProfile` for the name and photo).
`docs/e2e/drive-auth.spec.ts` drives the real Studio on `desktop`, `webkit-phone` and `gecko` with a
stubbed Google Identity Services: the token worker's own requests reach the fake Drive through
Playwright's context routes on all three engines (measured 2026-12-11). A real Google sign-in is
UNVERIFIED until the owner runs one.
