---
status: blocked
# blocked: the owner decided on 2026-12-25 that building starts after 1.0 and the Feybon rename (§11)
summary: Feybon goes multi-tenant on Cloudflare and Neon and keeps local-first and the no-account mode. Every hosted room is one Durable Object that holds the deck's Yjs document as one more replica beside the vault and Drive, after the Studio binds Live to the vault's own document. Hosted calls use the Cloudflare Realtime SFU, with TURN on 443. Neon keeps tenants, members and roles in one shared database with row-level security, and Neon Auth signs people in. Decks and assets stay out of Postgres. Peer Live stays free and gains our own relay and TURN. The owner gave four answers on 2026-12-25; building waits for 1.0 and the rename. Published prices give about $5 a month at 10 users, $130 at 1,000 and $19,200 at 100,000. Nine phases, one PR each. Design only; nothing is built or bought.
---

# Feybon multi-tenant, with a real-time server: rooms, calls and tenants on Cloudflare and Neon

**Date:** 2026-12-25 · **Status:** four answers from the owner on 2026-12-25 (§11: Q2, Q4, Q9, Q10); Q3 and Q5 to Q8 and the host
mapping are defaults not yet put to the owner; building starts after 1.0 and the Feybon rename · **Written by:** a worker for
the command center (`session_01DPMMjHboqSrg81guj7AHeg`), signed `picard` · **Reviewed by:** one `checker` and one
`fact-checker`, 2026-12-25. This version includes their fixes.

**Builds on:** [`2026-10-06-live-collaboration-roadmap.md`](./2026-10-06-live-collaboration-roadmap.md) (the server
path, steps 1 to 4; cited below as "the roadmap"),
[`2026-10-06-studio-live-collaboration.md`](./2026-10-06-studio-live-collaboration.md) (Tavola and the 4-person mesh;
"the Live note"), [`2026-06-14-yjs-collaboration-exploration.md`](./2026-06-14-yjs-collaboration-exploration.md)
(its Phase 2: a Durable Object relay), [`2026-06-15-webrtc-av-collaboration.md`](./2026-06-15-webrtc-av-collaboration.md)
(mesh against SFU), [`2026-11-22-local-first-drive-storage.md`](./2026-11-22-local-first-drive-storage.md) (the
vault and Drive sync; "the Drive note"), [`2026-11-12-chat-threads-crdt.md`](./2026-11-12-chat-threads-crdt.md)
(chats as Yjs) and [`2026-07-08-word-level-sync.md`](./2026-07-08-word-level-sync.md) (its third trigger: work that
moves onto a backend).

## The owner's words (2026-12-25, command center event `81dd457e-6130-4fa6-96e4-feee3dd7b20d`)

> "I want to set us up for multi tenant using neon and cloudflair. i want real WTC relay and realtime experience."
> "Ideal outcome i want is that we work exactly like we do or much better."

This note reads "WTC" as **WebRTC**. Question Q1 in §11 confirms that.

## Terms

| Term | Meaning |
|---|---|
| **Durable Object (DO)** | A small Cloudflare program with its own storage. Exactly one copy runs per name, so it suits one room |
| **SFU** | A media server. Each person sends one stream to it, and it forwards that stream to the others |
| **TURN** | A relay for WebRTC traffic when two browsers cannot connect directly. TURN over TLS on port 443 looks like HTTPS to a firewall |
| **RLS** | Row-level security: Postgres refuses any row a policy does not allow, even to a buggy query |
| **JWT, JWKS** | A signed sign-in token, and the public keys that check its signature |
| **CU-hour** | Neon's compute unit, about 4 GB of memory, billed per hour while it runs |
| **Tavola** | Our collaboration library (`docs/src/lib/tavola/`). It knows peers and bytes, and the Studio knows screens |
| **The knock** | Live's admission step: a guest asks to join, and someone already inside admits or denies them |
| **Filo** | The Studio's one undo history, which also owns named versions |
| **The vault** | The Studio's local store, shaped like a folder: OPFS in the browser, a real folder on desktop |

## 1. The answer

1. **One Durable Object per room.** A room is a deck that a team edits together. Its DO holds the deck's Yjs
   document and the chat, admits people and fans out presence. Tavola gains two things: a **server-host mode**, in
   which the DO plays the host that a browser plays today, and a **room adapter** that carries Tavola over one
   WebSocket on port 443. The Studio's Live panel, carets, presence and call UI stay as they are.
2. **The server is one more replica, never the only copy.** The editor saves to the vault first and mirrors to the
   member's own Drive, as today. The room is a third copy. A member who goes offline keeps editing, and Yjs merges
   their work when they reconnect. This needs one change first: today Live edits a separate Yjs document, so a hosted
   room binds the editor to **the vault's own deck document** (§3.3).
3. **Hosted calls use the Cloudflare Realtime SFU,** with TURN over TLS on 443 for strict firewalls. Peer Live keeps
   its mesh. Hosted rooms always use the SFU (§4.3).
4. **Neon holds tenants, members, roles, grants and usage, nothing else.** Deck, chat and asset bytes live in DOs and
   R2, never in Postgres. All tenants share one database, and RLS keeps their rows apart. A large customer can buy
   its own Neon project later. Neon Auth (managed Better Auth with its Organization plugin) signs people in.
5. **Every mode that works today keeps working, and peer Live gets better.** Solo local-first, Drive sync, peer Live
   with no account, and the desktop app all stay. Peer Live gains a relay we run and TURN credentials, which fixes
   most of the joins that fail today with *Nobody answered* (§5).
6. **No key reaches a client (#24), and every new sink is sanitized (#22).** Secrets live only in Worker secrets.
   The server never renders markup, and user files are served from a separate, cookieless origin (§7).

## 2. What exists today (main on 2026-12-25)

| Fact | Where | What it means here |
|---|---|---|
| Tavola's transport is one small interface: `send`, `onMessage`, `onPeerJoin`, `onPeerLeave`, `leave`, plus optional media (`addTrack`, `removeTrack`, `onTrack`) and diagnostics | `docs/src/lib/tavola/types.ts:22` | The room adapter is one new file next to `adapters/trystero.ts` |
| A Tavola host is a browser with a host key. Guests check the link's host fingerprint; handoff passes the role to another browser | `docs/src/lib/tavola/session.ts:222`, Live note §12.1 | A DO as host needs a server-host mode: the fingerprint becomes the room's server identity, and handoff does not apply |
| The cap is 4 because there are four session colors: `Math.min(opts.cap ?? DEFAULT_CAP, 4)` | `session.ts:176`, `:220-221` | More than 4 editors in a room needs a presence and color redesign, not just a server |
| Live builds a fresh `Y.Doc` per session, from the deck's Markdown, and binds it with `yCollab` and a per-person `Y.UndoManager` | `docs/src/components/studio/live/live-controller.ts:1002-1005`, `:1071-1074` | Live's document and the vault's are two lineages today |
| The vault's deck document is a separate `Y.Doc({ gc: false })` with stable client ids. A save is a line diff against the tab's base | `docs/src/lib/vault/deck-doc.ts:37-41`, Drive note §6.4 | One lineage means binding the editor to this document (§3.3) |
| While Live is bound, Filo records nothing; the session reaches Filo as one outside change when it ends | `docs/src/components/studio/StudioShell.tsx:5458-5460` | A room that never ends needs its own rule for when Filo takes a step (§3.3) |
| On load, an update built on a base the device does not have is set aside and reported, not merged | `deck-doc.ts:204-227` | The room adapter does the same, and §3.3 says what then happens |
| Trystero 0.26.0 over five pinned Nostr relays. The content security policy names each one | `docs/package.json:138`, `docs/src/components/studio/live/live-relays.js`, `2026-12-11-studio-csp.md` §8 | A Nostr relay we run is one more entry in the same list (§5) |
| The TURN slot is empty: `LIVE_TURN = []` | `docs/src/components/studio/live/live-ice.ts:13` | Phase 1 fills it |
| No server code of ours runs. The site is static on GitHub Pages | the command center's audit; `2026-12-20-1-0-readiness.md` | Every server piece here is new |
| Cloudflare: the Laticent account (`8545f0383e6ec803f5518a048f9ae266`) is empty except `calzata-test`. An older account holds today's site DNS. Neon: one free project, `calzata` | the command center's audit, 2026-12-25 | Feybon gets new zones, Workers and a new Neon project, all created by the owner |
| The owner holds `feybon.com`, `feybon.studio` and `feybon.org` (DNS at Squarespace today, moving to the Laticent account). `feybon.app` and `feybon.dev` are not held | the command center, 2026-12-25 | The Studio, API and rooms go under `feybon.studio`; user files under `feybon.com` (§6.4) |

## 3. Rooms and document sync on Workers and Durable Objects

### 3.1 The shape

```
browser / desktop ──wss://rooms.feybon.studio/r/<tenant>/<room>──▶ Worker: Origin check, routing
                                                                   │ idFromName("<tenant>:<room>")
                                                                   ▼
                                                    Room DO (one per room)
                                                    · first frame: JWT or ticket, checked
                                                    · deck doc + chat doc in SQLite
                                                    · roster, knock, roles, write rules
                                                    · presence fan-out, snapshots to R2
```

- **Who may enter.** The tenant comes from the URL. The token proves only who the caller is. On every join, the
  room checks in Postgres that the caller is **a member of that tenant, or holds a grant on that room** (a guest from
  another tenant, or with no tenant). A guessed room id gets nothing: the caller has neither.
- **How the token travels.** A browser WebSocket cannot set an `Authorization` header, and a query string ends up in
  logs. So the client opens the socket and sends its JWT, or its room ticket, as the **first frame**. The DO closes any
  socket that sends anything else first, or nothing within 5 s. The Worker refuses an upgrade whose `Origin` is not
  `https://feybon.studio` or the desktop app's origin, which stops cross-site WebSocket hijacking.
- **The DO is the host.** It runs Tavola's protocol (hello, knock, admit, deny, roster, remove, end) in server-host
  mode. Members with a role enter without knocking. A guest knocks, and a member with the editor role or higher
  admits them. The roster gate works as it does today: nothing goes to, or comes from, someone not admitted.
- **Roles bind writes, not only entry.** The DO drops document updates from a viewer and closes the socket of anyone
  who keeps sending them. A viewer's tampered client, or a viewer's copy edited offline on another device, cannot
  change the room.
- **Removal is immediate.** Removing a member, or revoking a grant, makes the Worker tell the DO, and the DO closes
  that person's open sockets. JWTs last 15 minutes, so a removed member's token stops working soon even without the
  push.
- **Hibernation, and no timers.** The DO uses the WebSocket Hibernation API. Cloudflare does not bill duration for an
  object that is idle and eligible to hibernate, and a pending operation keeps it in memory for up to 15 minutes
  ([DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)). So the DO batches writes with
  the Alarms API or on the next message, never with `setTimeout`, which would keep it billed the whole time anyone
  types (§8).
- **Reuse before writing (#15).** `y-partyserver` already runs Yjs sync on DOs. The DO-host phase starts with a spike:
  put Tavola's roster gate in front of `y-partyserver`, or carry `y-protocols` messages in Tavola's own frames. The
  spike decides by size and by whether the knock fits in front. The client adapter is the same either way.

### 3.2 Persistence

| What | Where | Why |
|---|---|---|
| Live updates | the DO's SQLite store: one row per batch, at most one per 2 s per room, flushed by an alarm | Rows cost $1.00 per million past 50 million a month; batching is the lever (§8) |
| Compacted base | the same store, rebuilt with `Y.mergeUpdates` past 500 rows or when the last member leaves | Lossless merges only, the Drive note's rule (§6.4 there) |
| Snapshot | R2, `t/<tenant>/rooms/<room>/base-<sha256>.yjs`, daily and on the last leave | Backup and export. A DO holds up to 10 GB ([DO limits](https://developers.cloudflare.com/durable-objects/platform/limits/)), and a heavily edited deck grows about 0.7 MB a year (Drive note §6.4) |
| Readable copy | R2, `t/<tenant>/rooms/<room>/deck.md`, after a quiet minute | The CLI and exports read Markdown, as they read `deck.md` from Drive today |
| Assets | R2, by content hash: `t/<tenant>/assets/<sha256>` | A file never changes once written, so it never conflicts, and the same bytes never upload twice (the vault's rule) |

### 3.3 One document, and offline merge with the vault and Drive

**The rule: every copy is a replica of one Yjs document, and no one's work is thrown away.** Today that rule does not
hold for Live: Live edits a fresh document built from Markdown, and the vault keeps another (§2). Merging two
lineages with Yjs would duplicate text, because the same edit would arrive twice with different ids. So the DO-host
phase changes the binding first:

- **A hosted room binds the editor to the vault's deck document.** `yCollab` binds CodeMirror to that document's
  `Y.Text`. While it is bound, the vault's line-diff save path is off, because the binding already writes every edit
  into the document. The vault still persists the document on its debounce, and Drive still mirrors it, as one more
  device's update files.
- **Moving a deck into a room forks it once, cleanly.** The room is seeded from a **garbage-collected snapshot of the
  current text**, not from the vault's full history. The vault keeps every deleted word (`gc: false`), and a room
  must not hand a member's private deleted drafts to the whole tenant. **The room's deck gets a new deck id**, so it
  has its own vault entry and its own Drive folder. The old deck id becomes a read-only backup on every device, so no
  device, and no Drive folder, ever merges the old history into the new one. From then on there is one lineage.
- **Offline and back.** Offline, edits wait in the vault. On reconnect, Yjs sync steps 1 and 2 exchange what each
  side lacks. Two members offline at once each edit their own replica and merge on reconnect, as two devices merge
  through Drive today. Updates are additive, so no upload overwrites anyone.
- **A stray update.** If an update arrives built on a base the receiver lacks (for example, a copy rebuilt from
  `deck.md`), it is set aside and reported, as the vault does on load today. The member's text is then merged into
  the room with the three-way text merge the vault already uses for outside edits. Nothing is dropped silently.
- **Drive stays the member's own copy.** The room never holds a member's Google token. Whether a team deck may be
  mirrored to a member's personal Drive at all is a tenant policy, and its default is Q8: a removed member keeps
  whatever their Drive holds.
- **Undo is each member's own.** Live already does this with a per-person `Y.UndoManager`, which the undo gate
  sanctions for Live today (`SANCTIONED_UNDO_STACKS` in `tools/check-ownership.js`). A hosted room keeps it.
- **Filo takes a step when the member pauses.** A room never "ends", so Filo cannot wait for the end as it does for
  a Live session. It records one outside change each time the member leaves the room, and after 10 minutes without
  an edit. Named versions stay in Filo.

The DO-host phase proves this on the real thing: room, vault and Drive replicas, two members offline plus a second
device of one member, all reconnect, and the test asserts that no line is duplicated or lost (§9).

### 3.4 What a room adds over a mesh session

| | Peer Live today | Hosted room |
|---|---|---|
| Outlives the host's tab | No (handoff only while another editor stays) | Yes |
| People per deck | 4, one per color | A per-tenant limit, once presence has more colors (§6.5) |
| Behind a strict firewall | Fails without TURN | One WSS connection to one host on 443 |
| History and "who changed this" | Local only | Kept in the room, each update tagged by member (`2547-p3-live-edit-attribution`) |
| Who can read the deck | Members only (end-to-end encrypted) | Members and the server (encrypted at rest). Q2 asks whether that is acceptable |

## 4. Voice and video: Cloudflare Realtime against today's mesh

### 4.1 Cost per person-hour

Opus voice runs about 32 kbit/s, 14.4 MB a stream per hour (the roadmap, §3.1). This note assumes video at about
500 kbit/s (360p), 225 MB a stream per hour. In a call of 4:

| | Mesh (today) | SFU (Realtime) |
|---|---|---|
| Upload per person | 3 streams | 1 stream |
| Download per person | 3 streams | 3 streams |
| What Cloudflare bills | nothing, unless TURN relays it | egress only: $0.05 a GB after 1,000 GB a month shared with TURN; ingress free ([Realtime pricing](https://developers.cloudflare.com/realtime/sfu/platform/pricing/)) |
| Audio, one person-hour | free when direct | 43 MB, about $0.002 |
| Video, one person-hour | free when direct; uploads run out past 5 or 6 people | 675 MB, about $0.034 |
| Strict firewalls | fail without TURN | TURN over TLS on 443 (`turn.cloudflare.com`, [TURN](https://developers.cloudflare.com/realtime/turn/)) |
| End-to-end encrypted | yes | encrypted to the SFU, then forwarded. End-to-end needs insertable streams, a later option |

**One price fact needs a check.** The pricing page says SFU and TURN share the 1,000 GB. The TURN page says TURN is
free with the SFU and $0.05 a GB otherwise. This note uses the stricter reading. Phase 1 reads the real bill.

### 4.2 The pieces

- **The Worker holds the Realtime app secret** and proxies the calls a client needs: create a session, add tracks,
  renegotiate, close. The client sends its SDP and never sees the secret.
- **TURN credentials** come from the Worker for each join. They must be short-lived, as the roadmap says; this note
  picks 1 hour. Peer Live and hosted rooms share the endpoint.
- **Tavola already has the seam.** The room adapter implements `addTrack`, `removeTrack` and `onTrack` with Realtime
  sessions. The call UI, mute, the speaking ring and the device picker stay.
- **Media signaling rides the room socket.** The DO tells each member which tracks to pull, and the client pulls them
  through the Worker.

### 4.3 The cutover point

**Recommended: hosted rooms always use the SFU, and peer Live always uses the mesh.** The alternative, mesh up to 4
and SFU above, runs two media paths in one room and renegotiates when the fifth person joins, the moment a call is
most likely to drop. Audio on the SFU costs about $0.002 a person-hour, which is cheaper than maintaining two paths.
Peer Live keeps the mesh because it has no server, and its cap of 4 keeps the mesh within its limits.

## 5. The no-account and self-hosted modes

"Exactly like we do or much better" means four things keep working: solo, Drive sync, peer Live and the desktop app.

| Mode | Today | After this plan |
|---|---|---|
| **Solo, local-first** | the vault; no network | unchanged. No room code loads until a room or a live link opens (a lazy import, as Live does today) |
| **Drive sync** | the member's own Drive, `drive.file` | unchanged for personal decks; a tenant policy for team decks (Q8) |
| **Peer Live, no account** | Trystero over 5 public Nostr relays; no TURN; 4 people | **better.** A Nostr relay we run on `rooms.feybon.studio` goes first in the same relay list. It needs no new Trystero strategy and no new dependency, and the CSP gains one origin. Peers announce on every relay in the list, so the public relays still work as a fallback. TURN credentials come from the Worker. Still no account, still end-to-end encrypted, still 4 people |
| **Desktop app** | the vault on disk | the same, plus sign-in through the system browser with a loopback redirect and the token in the OS keychain (the Drive note's desktop pattern, §4.1 there) |
| **A company's own server** | not possible | the room Worker is written against a small storage interface, so it can deploy to the company's own Cloudflare account. Running it on `workerd` (Cloudflare's open-source runtime) off Cloudflare is a spike in phase 8, not a promise. The Realtime SFU exists only on Cloudflare, so a self-hosted room uses the mesh or brings its own SFU through a second media adapter |

**Measured against today.** Today a join takes a median of 973 ms over the public relays (Live note §7.1). Phase 1
runs the same spike through our relay and reports both medians.

**What TURN fixes, and what it costs.** The roadmap's numbers (§3.1): about one join in five to ten fails overall, and
10 to 25 % fail on strict networks. A relayed person-hour of a 4-person audio call is about 85 MB. Hosted calls spend
the free 1,000 GB first: by §8's numbers they use it up at about 560 users. After that, every relayed peer hour costs
about $0.004. Two guards:

- **Peer TURN has its own monthly cap,** apart from tenants' usage. Past it, peer Live falls back to no TURN (today's
  behavior) and says why.
- **Minting needs a human.** The Worker mints TURN credentials only with a valid Cloudflare Turnstile token, plus a
  per-IP limit. That stops a script from draining the cap for everyone, the problem the roadmap found with a public
  TURN key (row B′). Turnstile loads a script and a frame from `challenges.cloudflare.com`, so the Studio's content
  security policy adds that origin for scripts and frames, and phase 1 checks that the desktop app's webview runs it.

## 6. Multi-tenant on Neon

### 6.1 The model

```
tenant (an organization in Neon Auth)        ← billing, limits, region
  ├─ member (user × tenant, role)            ← owner · admin · editor · viewer
  ├─ invitation (email, role, expiry)
  ├─ room (id, title, created_by, r2_prefix, archived_at)
  ├─ room_grant (room × user or email, role, revoked_at)  ← guests from outside the tenant
  ├─ usage_day (tenant, day, sfu_gb, turn_gb, do_gb_s, r2_gb, members_active)
  └─ audit (tenant, actor, verb, target, at)
```

- **Neon Auth's Organization plugin** supplies tenants, members, invitations and the roles owner, admin and member
  ([Organization plugin](https://neon.com/docs/auth/guides/plugins/organization)). Feybon adds editor and viewer on
  each membership, plus room grants for guests.
- **Postgres holds no content.** Keystrokes never touch it: the DO answers them. Postgres is on the path at sign-in,
  room join, invite, revoke and the daily usage roll-up, so Neon's compute can scale to zero at night while tenants
  are few.

### 6.2 Isolation: one shared database with RLS, a project per tenant as a paid tier

| | Shared schema + RLS (recommended) | A Neon branch per tenant | A Neon project per tenant |
|---|---|---|---|
| Isolation | Postgres enforces it per row: `tenant_id` on every table, and a policy that compares it to the caller's tenant | Good if each branch starts from an empty parent | Complete: own compute, storage and restore point |
| Limits | none that matter here | 10 branches a project on Launch, 25 on Scale, $1.50 a month each past that | 100 projects on Launch; 1,000 on Scale, "can be increased on request" ([pricing](https://neon.com/pricing)) |
| Ops cost | one schema, one migration | a migration per branch, and branches are meant for development | a migration per project, a connection string per tenant, a catalog to route by |
| Neon's advice | "a common choice" | not offered as a tenant pattern | "project-per-user", recommended when possible ([multitenancy guide](https://neon.com/docs/guides/multitenancy)) |

**This note goes against Neon's advice for the default, on ops cost.** Feybon's Postgres holds only metadata, and
tenants will be many and small. Migrating thousands of projects and routing every request through a catalog costs
more than RLS does. A **dedicated tier** gives a paying tenant its own project behind the same data-access interface
(phase 8).

**How RLS is applied.** The Worker verifies the JWT and runs each request in one transaction that first sets the
caller's claims, as Neon's serverless driver documents
([JWT self-verification](https://neon.com/docs/serverless/serverless-driver-configuration)). Every policy reads the
caller from those claims. The Worker connects as a role without `BYPASSRLS`. The tenants phase proves, on a real Neon
branch, that tenant A cannot read tenant B's rows.

### 6.3 Sign-in and room tickets

| | Neon Auth (recommended) | WorkOS AuthKit |
|---|---|---|
| Where users live | the same database, schema `neon_auth`, built to work with RLS ([about](https://neon.com/docs/auth/about)) | WorkOS |
| Organizations | the Organization plugin | yes, plus SSO and SCIM for enterprise |
| Checked in the Worker | the JWT plugin's public JWKS endpoint ([JWT](https://neon.com/docs/auth/guides/plugins/jwt)) | its JWKS |
| Price | included: 60,000 monthly active users a project on Free, 1 million on Launch and Scale ([pricing](https://neon.com/pricing)) | not read for this note |
| Caveats | AWS regions only; not on projects with IP Allow or Private Networking; Google's shared credentials are for development, so production needs Feybon's own Google OAuth client | a second vendor |

**Recommended: Neon Auth now; enterprise SSO when a buyer asks.** Every request is checked by one function in the
Worker, `verify(jwt) → user`, followed by the membership-or-grant lookup. A later SSO provider replaces that one
function.

**Sign-in stays separate from Drive.** The Drive token stays as it is today: Google Identity Services in the browser,
`drive.file`, in memory only. Signing in to Feybon grants no Drive access, and connecting Drive signs no one in. The
Drive note's rulings stand.

**Room tickets for guests.** An invite to someone outside the tenant writes a `room_grant` row and mints a ticket:
an HMAC-signed `{tenant, room, grant_id, expiry}`. The link carries it in the hash fragment, as Live's link does, so
no server logs it. The client sends it as the first frame. Every join looks up the grant, so revoking the grant stops
the ticket at once, and the revoke push closes the guest's socket (`2547-p3-rotate-link-on-remove`). The guest still
knocks.

### 6.4 Hosts

| Host | Serves |
|---|---|
| `feybon.com` | the site, the docs and the playground |
| `feybon.studio` | the Studio's home |
| `api.feybon.studio` | the Worker: sessions, tenants, invitations, TURN credentials, the Realtime proxy |
| `rooms.feybon.studio` | WebSocket upgrades to room DOs, and our Nostr relay for peer Live |
| `files.feybon.com` | user files from R2. It is a different site from the Studio, so the Studio's cookies never reach it (§7). `feybon.com` must never set a cookie for all its subdomains |
| `feybon.org` | redirects to `feybon.com` (to be confirmed at the rename's domain move (S8)) |

This mapping comes from the command center's message of 2026-12-25 (notification
`3c778ca1-65a9-4a4f-99fc-ded0416c105f`), which gives it as the owner's and says the rename's domain move (S8) confirms it. No
owner turn for it was checked here, so treat it as the plan of record until that PR confirms it. The Studio, its API and its rooms share one site,
so sign-in cookies stay first-party (the Drive note found the same need, §4.2 there). User files sit on the other
site on purpose.

**Moving the Studio to `feybon.studio` changes its origin, and the rename's plan owns that move.** Three things
follow from it. The vault, chats and settings live in storage tied to the old origin (OPFS, IndexedDB,
localStorage), so people's local decks need a migration across the move. The Drive OAuth client needs the new
origin in its allowed JavaScript origins. And one GitHub Pages site serves one custom domain, so the site on
`feybon.com` and the Studio on `feybon.studio` need a hosting plan.

A Worker custom domain needs its zone on Cloudflare, so the zones move from Squarespace to the
Laticent account first.

### 6.5 Per-tenant limits

The DO and the Worker enforce them. Neon holds the counters, which the DO reports at the last leave and hourly.

| Limit | Free tenant (proposed) | Paid tenant (proposed) | Enforced by |
|---|---|---|---|
| Members | 5 | by seat | Worker, at invite |
| Editors in one room | 4 until presence has more colors, then 8 | 25 | DO, at admit ("This room is full") |
| People on a call with video | 4 | 16 | DO, at the media join |
| R2 storage | 1 GB | 100 GB, then metered | Worker, at upload |
| SFU + TURN egress | 10 GB a month | metered, under a cap the admin sets | DO, from the counter. Past the cap, video stops first, then audio, with a message |
| Updates | 50 a second per member, 1 MB each | the same | DO. Past it, the socket closes with a reason (`2547-p3-live-editor-trust-and-rate-limits`) |

These are starting values. Q9 asks whether free tenants exist at all, and the owner sets the numbers.

## 7. Security

- **#22: sanitize every sink, including new ones.**
  - The DO never renders markup and never serves HTML. It stores Yjs bytes.
  - Every client sanitizes what it renders, as Live does today, because another member's update is untrusted:
    markup through `sanitizeSlideHtml`, every `<style>` through `sanitizeStyleText`.
  - **User files are a new sink.** An SVG or HTML file served from a Feybon host could run script with that host's
    cookies. So files are served only from `files.feybon.com`, a different site with no cookies, and only through
    URLs the Worker signs for a member and that expire after an hour, so knowing a file's path is not enough. The
    Studio's content security policy adds `files.feybon.com` for images and media only. Responses carry
    `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`, and only types on an allowlist are
    served inline; anything else downloads (`Content-Disposition: attachment`). This sink joins the #22 gate, with
    its justification, in the assets phase.
  - A later server path that renders (thumbnails, link previews, an invite email that shows a deck title, a server
    PDF) is a new sink too. It uses the same sanitizers and joins the gate before it ships.
- **#24: no keys in clients.** The Realtime app secret, the TURN key, the Neon connection string, the ticket HMAC key,
  the Turnstile secret and R2 credentials are Worker secrets only. The site bundle names none of them, and the
  existing gate's name check extends to them. Deploying them needs a GitHub secret and a `wrangler deploy` job. That
  is a CI change, so it is the owner's call (§10).
- **Tenant isolation, three layers.** The room checks membership or grant on every join. The DO checks the role on
  every write. RLS in Postgres refuses another tenant's rows even if both checks have a bug.
- **Sockets.** The token travels in the first frame, never the URL. The Worker checks `Origin`. Removal closes open
  sockets. JWTs last 15 minutes.
- **Input limits.** Updates over 1 MB, malformed Yjs and floods close the socket, so one member cannot crash a room.
- **What the server sees.** A hosted room can read the deck, encrypted at rest. Peer Live cannot. Q2 offers
  end-to-end encrypted rooms instead, at a price: no server compaction, rendering, search or readable backup.
- **Privacy notice.** Hosted rooms add Cloudflare (rooms, calls, files) and Neon (accounts) as processors. The 1.0
  privacy page (#3652.1) names them before the tenants phase reaches anyone outside the team.

## 8. Cost at 10, 1,000 and 100,000 users

**Prices,** read 2026-12-25 from the pages linked (each page's last update in brackets):

- [Workers](https://developers.cloudflare.com/workers/platform/pricing/) (2026-12-21): $5 a month minimum; 10
  million requests included, then $0.30 a million; 30 million CPU ms included, then $0.02 a million; no egress charge.
- [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) (2026-12-23): 1 million
  requests included, then $0.15 a million; incoming WebSocket messages bill at 20 to 1. Duration: 400,000 GB-s
  included, then $12.50 a million GB-s, at 128 MB per object (counted here as 0.128 GB). SQLite rows written: 50
  million included, then $1.00 a million. Storage: 5 GB-month included, then $0.20 a GB-month.
- [R2](https://developers.cloudflare.com/r2/pricing/) (2026-12-15): $0.0185 a GB-month for new subscriptions from
  2027-01-01 (an existing subscription keeps $0.015 until 2027-03-15); Class A $4.50 a million; Class B $0.36 a
  million; free egress; 10 GB, 1 million Class A and 10 million Class B free each month.
- [Realtime](https://developers.cloudflare.com/realtime/sfu/platform/pricing/) (2026-09-22): $0.05 a GB of egress
  after 1,000 GB a month, shared by SFU and TURN; ingress free.
- [Neon](https://neon.com/pricing) (2026-12-23): Free $0; Launch $0.106 a CU-hour; Scale $0.222 a CU-hour; storage
  $0.35 a GB-month; Neon Auth included.

**Usage per active user per month, assumed.** The metering phase replaces each with a measurement.

| Item | Assumed | Why |
|---|---|---|
| DO billable time | 10 hours of the 40 connected hours | billed only while not eligible to hibernate: during typing bursts and pending alarms. With timers, all 40 would bill |
| Incoming socket messages | 72,000 (0.5 a second over 40 hours), billed as 3,600 requests | edits and throttled cursors |
| SQLite rows written | 18,000 (one batch per 2 s over 10 editing hours) | §3.2 |
| DO storage | 5 MB | a few decks with a year of history |
| Calls | 10 h of audio and 2 h of video, in calls of 4 | about 1.8 GB of SFU egress |
| R2 | 0.5 GB stored, 2,000 writes, 10,000 reads | files and snapshots |
| API requests | 2,000, at 5 ms of CPU each | sign-in, joins, uploads |

**The totals, a month.**

| | 10 users | 1,000 users | 100,000 users |
|---|---|---|---|
| Workers base | $5 | $5 | $5 |
| Workers requests and CPU | $0 | $0 | $57 + $19 |
| DO requests | $0 | $0.39 | $54 |
| DO duration | $0 (46,000 GB-s, included) | $53 | $5,755 |
| DO rows written and storage | $0 | $0 | $1,750 + $100 |
| Realtime (SFU + TURN) | $0 (18 GB, free) | $40 | $8,950 |
| R2 | $0 (5 GB, free) | $14 | $2,177 |
| Neon | $0 (Free plan) | about $20 (Launch, scales to zero at night) | about $350 (Scale, about 2 CU always on) |
| **Total** | **about $5** | **about $130** | **about $19,200** |
| **Per user** | $0.50 | $0.13 | $0.19 |
| **Per 10-person tenant** | $5.00 | $1.30 | $1.90 |

Figures are rounded: Realtime uses 1.8 GB a user (1.78 exactly gives $8,860).

**What moves the totals.**

- **Video.** At 10 h of video a user instead of 2, Realtime at 100,000 users rises from about $8,950 to about $35,900.
- **Hibernation.** If rooms bill all 40 connected hours, DO duration at 100,000 users rises from about $5,755 to about
  $23,000. That is why §3.1 forbids timers.
- **Batching.** One batch per 10 s instead of 2 s cuts rows written from $1,750 to about $310.
- **Neon stays small** because keystrokes never reach Postgres.
- **Peer Live costs almost nothing:** only the TURN it relays, under its own cap.

## 9. Phases, each a shippable PR

One branch and one PR each (#17). Server code lives in a new top-level `services/` folder. This line has 3 or more
PRs, so the plan gate applies (`engineering/workflow/fleet.md` §🗺️ Plan gate): Q10 is that confirmation. **Nothing
that stores user content goes live before sign-in and tenants exist:** phase 2 runs only on local `wrangler dev`,
with no public route.

| # | PR | Delivers | Proof plan: claim → surface | Owner's part |
|---|---|---|---|---|
| 1 | **Relay and TURN Worker** (`services/edge/`) | our Nostr relay on `rooms.feybon.studio`, first in `live-relays.js`; Turnstile's origin in the CSP; `api.feybon.studio/turn` mints 1-hour credentials behind Turnstile, a per-IP limit and a monthly cap | two browsers join through our relay → `browser` (local); a join needing TURN across two real networks → `person` (Live note §8.1 runbook); join median against 973 ms → `live`; no secret in the bundle → `unit` (gate); Turnstile runs in the desktop app → `macOS`, `Windows` (UNVERIFIED until a device run) | Workers Paid ($5 a month); zones moved; a TURN key; a Turnstile site; the deploy job (a CI change) |
| 2 | **Room adapter, relay-only DO** (`docs/src/lib/tavola/adapters/room-ws.ts`) | Tavola over one WebSocket to a DO, first-frame auth stubbed; local only | Tavola's protocol suite passes on the adapter → `unit`; two contexts edit through a local DO → `browser` | none |
| 3 | **Tenants and sign-in** | Neon schema and RLS, Neon Auth with organizations, `verify()`, membership and grants, invites, the workspace in the Library, the privacy page | tenant A cannot read tenant B on a real Neon branch → `unit`; sign in, create a tenant, invite, accept → `browser`; desktop sign-in → `macOS`, `Windows` (UNVERIFIED until a device run) | a Neon project "feybon" on Launch, in the region Q7 picks; a production Google OAuth client |
| 4 | **The DO is the host** | Tavola's server-host mode; the editor bound to the vault's document (§3.3); the clean fork on move; role-bound writes; revoke push; SQLite, alarms, compaction, R2 snapshots; the `y-partyserver` verdict | room, vault and Drive replicas, two members offline plus one member's second device, reconnect, no line duplicated or lost → `browser` on the fake Drive; a deleted draft is absent from the room → `unit`; a viewer's update is dropped → `unit`; a removed member's socket closes → `browser`; the DO stops billing when idle → `live` (GB-s before and after); an offline phone rejoins → `person` | an R2 bucket |
| 5 | **Hosted calls on the Realtime SFU** | the adapter's media half; the Realtime proxy; more video tiles | 6 people with audio and 4 with video → `browser` (fake devices); a call with UDP blocked → `person`; iPhone and iPad calls → `iPhone`, `iPad` (UNVERIFIED until a device run) | a Realtime SFU app |
| 6 | **Files, Drive policy, more colors** | team files in R2 on `files.feybon.com` with the §7 headers; the Drive policy for team decks; presence with more than 4 colors | a file uploaded twice is stored once → `unit`; an SVG with script does not run → `browser`; an unsigned or expired file URL is refused → `unit`; the new sink is in the #22 gate → `unit`; 8 editors with distinct colors → `browser` | none |
| 7 | **Limits and metering** | §6.5 enforced; `usage_day`; an admin usage view; §8's assumptions replaced with measurements | a full room refuses the next editor → `unit`; an hour of editing costs what §8 says, within 2× → `live` | spend caps and alerts on both accounts |
| 8 | **Self-host and dedicated** | the room Worker on a customer's own Cloudflare account; the `workerd` spike; a project per tenant behind the data interface | a fresh account deploys from the README alone → `person` | a customer who asks |
| 9 | **Retire what the server replaced** | the public Nostr relays drop to fallback only, if phase 1's numbers say so | the join failure rate falls → `post-merge` (connection telemetry) | none |

Phases 1 and 2 can run in parallel, two sessions at most (#25). Each is a new feature, so Q10 also says whether this
starts before 1.0.

## 10. What needs owner accounts or money

Agents never create accounts, claim names or spend money. These are the owner's steps, in the order phases need them:

| Step | For | Cost | Phase |
|---|---|---|---|
| Move `feybon.com`, `.studio` and `.org` DNS from Squarespace to the Laticent Cloudflare account | Worker custom domains, the files host | $0 | 1 |
| Turn on Workers Paid on the Laticent account | DOs without daily hard stops | $5 a month minimum | 1 |
| Create a Realtime TURN key and a Turnstile site; later an SFU app | TURN, calls | free to 1,000 GB a month | 1, 5 |
| Add a GitHub secret and approve a `wrangler deploy` job | deploying the Worker (#24; a CI change) | $0 | 1 |
| Create a Neon project "feybon" on Launch, in an AWS region | tenants, Neon Auth | about $0 to $20 a month at first | 3 |
| Create a production Google OAuth client for sign-in, separate from the Drive client | sign-in with Google | $0 | 3 |
| Create an R2 bucket | snapshots, files | free to 10 GB | 4 |
| Set billing alerts and spend caps on both accounts | protection from a runaway bill | $0 | 7 |

## 11. The owner's answers (2026-12-25)

The command center put the questions to the owner in one dialog (command center event
`0413acad-a741-4e53-9d73-3bbc7a4b0fe4`, checked at the source by this session). The answers, verbatim:

| Question | The owner's answer | What it settles |
|---|---|---|
| Q2: may a hosted room's server read the deck? | "Readable, encrypted at rest (Recommended)" | §3.4 and §7 stand as written |
| Q4: add our own relay to peer Live? | "Add our relay (Recommended)" | §5 stands: our relay and TURN, behind Turnstile and a 200 GB monthly cap |
| Q9: free tenants? | "Free with small limits (Recommended)" | §6.5's free column, plus a $100 a month spend alert |
| Q10: when does building start? | "After 1.0 and the rename" | No build session until 1.0 and the Feybon rename are done |

- **The rename's code and docs shipped** (#4534, merged 2026-12-26); its domain move (S8) has not. The command
  center reports that counsel approved the Feybon name. Building still waits for 1.0, and §6.4's host and origin
  items still wait for the domain move.
- **Q1** was not asked separately. The note keeps "WebRTC" as the reading of "WTC", and the owner can correct it.
- **Q3, Q5, Q6, Q7 and Q8 were not in the owner's dialog.** This session sent them to the command center as
  defaults, and the command center reports no objection. They stay **defaults not yet put to the owner**: the first
  build session puts them to the owner before it relies on them.
- **Q7's hosts changed** to the mapping the command center relayed (§6.4): user files moved from `feybon.org` to
  `files.feybon.com`.

### 11.1 The questions as asked

**Earlier calls this touches.** On 2026-10-06 the owner ruled "No server, no account, no cost, nothing stored by us"
for Live (Live note §10). On 2026-12-11 the owner asked for no new infrastructure for Drive auth (Drive note §4.4).
This plan adds a server and accounts **beside** those modes and keeps them working; it does not replace them. Q4 and
Q8 keep the earlier rulings wherever the owner wants them kept.

**To decide now:**

- **Q1.** Does "WTC" mean WebRTC, real-time voice, video and editing through a relay? Recommended: yes.
- **Q2.** Can a hosted room's server read the deck? (a) **Yes, encrypted at rest** (recommended): compaction,
  snapshots, a readable backup and later server features work. (b) End-to-end encrypted: the same privacy as peer
  Live, but no server compaction, rendering or search, and more client work.
- **Q4.** Peer Live with no account: (a) **add our own relay and TURN, behind Turnstile and a monthly cap of 200 GB
  (about $10 once hosted calls use the free 1,000 GB)** (recommended): it fixes most failed joins. (b) Leave it as it
  is today.
- **Q9.** Money: (a) **free tenants exist, with the §6.5 limits, and the Cloudflare account has a $100 a month spend
  alert until paid plans exist** (recommended). (b) Paid tenants only: no free cost, but no free trial either.
- **Q10.** The plan gate: (a) go: phases 1 and 2 start now, two sessions, and the owner does phase 1's §10 steps
  (recommended). (b) **Wait until after 1.0 and the Feybon rename (the owner's pick).**

**Defaults unless the owner objects:**

- **Q3.** Hosted calls always on the SFU (§4.3). The other choice: mesh up to 4, then SFU, which is free for small
  calls but can drop a call when the fifth person joins.
- **Q5.** One shared database with RLS, and a Neon project per tenant as a paid tier (§6.2). The other choice: a
  project per tenant from the start, as Neon advises: the strongest isolation, but a migration and a connection
  string per tenant.
- **Q6.** Neon Auth for sign-in (§6.3). The other choice: WorkOS, with SSO now and a second vendor.
- **Q7.** Hosts as §6.4 maps them (the Studio, API and rooms under `feybon.studio`; files under `feybon.com`) on the Laticent Cloudflare account, and data in the US (a Neon AWS US region; DOs
  where Cloudflare places them). The other choice: EU residency (a Neon EU region and DOs pinned to the EU
  jurisdiction), which costs the same and adds latency for US members.
- **Q8.** Team decks are not mirrored to members' personal Drives unless a tenant admin allows it. Personal decks
  sync as today. The other choice: mirror by default, so members keep an offline copy, and a removed member keeps it
  too.

## 12. What was not checked

- No account, project, bucket or Worker was created. Every price comes from a published page, not a bill.
- §8's usage is assumed. Phase 7 measures it.
- That `y-partyserver` hibernates as needed, and that Neon Auth supports a desktop loopback redirect: not tested.
- `workerd` running DOs off Cloudflare: not tested (phase 8).
- The Realtime pricing page and the TURN page disagree on TURN billing (§4.1).
- WorkOS prices were not read.
- No design-competition was run. The owner fixed the vendors, and the remaining forks fit as the questions in §11.
