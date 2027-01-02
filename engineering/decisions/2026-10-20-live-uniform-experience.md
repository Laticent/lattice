---
status: proposed
summary: >
  Feedback on Live: it syncs the editor and preview but not Coach, the AI chat, open panels,
  Present or anyone's actions. An audit of what a session shares found a sharper problem first:
  two members can see DIFFERENT slides, because an un-themed deck renders in each viewer's own
  site palette and mode, and the host's saved palettes, finishes and layouts never reach a
  guest. Proposed: five tiers of Studio state (deck truth, activity, follow, shared on purpose,
  never), sync the meaning of an action rather than the click, and a safety model where the
  RECEIVER decides and every message type has a named sender. Present together is host-started
  with idle members joining at once; narration rides the call mix, with compressed clips from
  the presenter for members off the call; Show me plays on every screen at once on a local
  practice deck; pointers are plain overlays that cannot click. Hardened by the adversarial trio
  the same day; the owner settled every choice on 2026-10-20.
companion:
  - ./2026-10-06-studio-live-collaboration.md
  - ./2026-10-06-live-collaboration-roadmap.md
  - ./2026-10-16-npm-plugin-threat-model.md
  - ./2026-08-17-theme-css-is-a-preview-sink.md
---

# Live — as uniform an experience as we can give, and where it stops

**Date:** 2026-10-20
**Status:** Proposed; every design choice is settled (§5). Nothing is built. Reviewed by the
adversarial trio (red team, inversion, checker) on 2026-10-20; §9 records what each found.
**Decision owner:** Sharmarke

## 1. The ask

> Live syncs the editor and preview but not the chat or Coach. It doesn't sync user actions
> like opening panels or clicking buttons. Some things we may not want to sync, for privacy or
> security, but people who collaborate should have as uniform a live experience as possible.

And, the same day:

> There needs to be support for Present mode, narration, guide and caption. We want people to
> share the Present experience. We also want Show me to be shared so someone can teach Feybon
> with little effort. Finally we want to share mouse movement and actions so people can see what
> is happening, via Vetrina, since we don't want people taking over one's real mouse. All of
> this needs to be safe, so you don't have a situation where someone uploads something from your
> computer to the Library.

## 2. What a session shares today

Read from `docs/src/components/studio/live/` and `docs/src/lib/tavola/` on `main` at `3bf8a7c`.

| Shared | Channel |
|---|---|
| The deck markdown | Yjs `doc.getText('source')` (`live-controller.ts:526`) |
| Caret and selection, active slide, "typing", name, color | Awareness fields (`AwState`, `live-controller.ts:190`), rebuilt from a whitelist on receipt; cursor, slide and typing can each be withheld (design note §12.3) |
| Mic state, chat, join and leave lines | Tavola posts (`post()`, `live-controller.ts:1391`); chat `say` goes through the host, which numbers it |
| Roster, the session clock | Tavola control messages from the host |
| "Bring everyone here" | A `summon` awareness field, honored only from the host (`live-controller.ts:321`) |
| Follow | Your active slide tracks one member's `slide`. Nothing else follows |

A session holds at most four people (`tavola/session.ts:205`). Everything else lives in one
browser: the open panel (`activeAssistant`), the view (`view`, `editMode`), Present
(`presentOpen`), the Coach card (`coachCard`), the Architect transcript, comments, checkpoints,
the site palette (`palette`) and mode (`mode`), and the Library (`savedThemes`,
`localLayouts`, `savedFinishes`).

## 3. Finding: two members can see different slides

This is a correctness bug, not a missing feature: Live's promise is one deck.

**Reproduced (item 1) on 2026-10-20** with two real headless Chromium processes, the real Tavola
and Trystero transport and real WebRTC, driven by a throwaway script built from `tools/live-session-check.mjs`'s session
steps (its source is in PR #2810's comments). The host ran Indaco dark, the guest Cuoio light, and the host
replaced its deck with a two-slide deck with no `theme:` line before starting the session. After
the guest was admitted the editor text was identical on both sides, and the preview frames read:

| Member | Site palette, mode | Slide frame's palette | Slide background | Text color |
|---|---|---|---|---|
| Host | indaco, dark | `indaco-dark` | `rgb(0, 29, 51)` | `rgb(203, 217, 232)` |
| Guest | cuoio, light | `cuoio` | `rgb(250, 247, 242)` | `rgb(107, 93, 79)` |

Items 2 and 3 are confirmed by reading only: reproducing them needs a saved palette in the host's
Library, which slice 1b's test sets up.

1. **An un-themed deck renders in each viewer's own look.** `resolveDeckTheme` falls back to
   `sitePalette` and `siteMode` when the deck names no `theme:` (`StudioShell.tsx:3652-3669`).
   Those come from each browser's `localStorage` (`:921-923`) and `data-mode` (`:3633`). A host
   in Indaco dark and a guest in Cuoio light see two different decks.
2. **The deck's Library dependencies stay behind.** A deck whose `theme:` names a saved palette
   resolves its CSS from `savedThemes` (`StudioShell.tsx:3662`); saved layouts and finishes
   resolve the same way. A guest has none of the host's records, so those slides fall back.
   The `.feybon` file already solves this for export: `deckPackages` (`StudioShell.tsx:3674`)
   collects the records the deck uses. Live does not send them.
3. **Coach disagrees.** Its findings are deterministic from the source (`assessDeck`,
   `StudioShell.tsx:3298`), which is why it looks synced, but they also read `localNames` and
   `editorPalettes`. A guest gets "unknown component/theme" findings the host does not.

Fixing 2 fixes 3.

## 4. The model: sync the meaning of an action, not the click

Replaying raw clicks fails three ways: layouts differ (a phone has no left rail), a click can
spend another person's money (the Architect runs on each member's own OpenRouter key), and it
moves people who did not ask to move. So every piece of state gets exactly one tier:

| Tier | Rule | Members |
|---|---|---|
| **1. Deck truth** | Identical for everyone; no opt-out | Source (done); the session's look (§5.1); the saved palettes and finishes the deck uses |
| **2. Activity** | Everyone can see it; it moves no one; withholdable like the cursor | Panel open ("in Coach"), view, presenting, the Coach card they read, "asking the AI", pointer (§7.6) |
| **3. Follow** | You opt in to mirror one person | Slide, panel, view, the Slide and Deck settings panels and their section, and the leader's Present (amended 2026-10-21, `2026-10-21-follow-over-tavola.md`). A settings row the leader is in is *marked* on your screen, never filled with their value |
| **4. Room events** | Started by the host (or a member the host allows); every idle member joins; anyone can leave | Present together (§7.2), Show me (§7.5) |
| **5. Shared on purpose** | The owner shares each item | An AI chat turn; comments (slice 6); checkpoints (not planned) |
| **6. Never** | Private by construction | API keys and AI cost, unsent drafts, settings (including CC, Voice and Guide switches), devices, crash reports, Library records the deck does not use |

The rule for a new piece of state: name its tier in the PR that adds it.

## 5. Decisions (owner, 2026-10-20)

Two rounds of questions, then a third after the adversarial trio. Where a later round changed
an earlier answer, only the final one is listed, with what changed.

1. **The session's look is frozen when sharing starts.** The host's resolved palette and mode
   at that moment become the look of an un-themed deck for every member, and they survive a host
   drop and a takeover (design note §12.1). A built-in palette travels by name. A saved palette
   used as the host's site palette is a Library record the deck does not use, so the host is
   asked first: "Share your palette Acme Brand so everyone sees the same deck?" If they decline,
   members use the default palette. The frozen mode also applies to a deck that names a palette but
   pins no mode. Each member's Studio chrome keeps their own palette, and exports are unchanged:
   a member's PDF or PPTX renders as it would outside the session. Nothing is written into the
   deck. Since slice 1b the host is asked (§7.1): the saved palette is listed in the Live panel with
   a Share button until the host shares it. *(Round 1 said "the host's look"; the trio showed it leaked a record
   and flipped on a takeover.)*
2. **Library dependencies: CSS arrives, code waits.** Saved palettes and finishes the deck uses
   travel as the same records `deckPackages` builds. Each goes through the existing import gate
   (`refuseImportedTheme`, `import-gate.ts:97`) on receipt, then `sanitizeStyleText` (HARD RULE
   #22). `sanitizeStyleText` alone is not enough: by its own docblock it lets a stylesheet fetch
   (`lib/core/sanitize-style-text.mjs:33-37`). A layout with `transform.js` is code from
   another person (`2026-10-16-npm-plugin-threat-model.md`): it falls back with a label in the
   first build, and a session-only trust set keyed by the package's SHA-256 comes later. It
   does not reuse the door approvals, which persist in `localStorage` by name
   (`code-packages/door.ts:62`).
3. **AI chat: activity plus opt-in share.** The room sees "Amina is asking the AI" (tier 2) and
   "Amina applied an AI edit to slide 3" (a system line, designed in design note §5.7 and never
   built). A turn reaches the room only when its owner presses Share, as a read-only card in the
   people chat.
4. **Follow goes wide.** Following someone mirrors their slide, panel (Coach, Lenses, Library,
   never their Chat), view, the Slide or Deck settings panel with its section, and their Present
   (amended 2026-10-21: owner decisions D1 to D3 in `2026-10-21-follow-over-tavola.md`). Any action of
   your own stops following. On a width where their panel does not exist, you follow the slide and see a
   label. Inputs, dropdowns and sliders are followed as a *marker on the row*, not as a replayed value;
   Setup (workspace settings) is shown as open, with its tab, and is never opened for the follower.
5. **Present together is host-started; idle members join.** Only the host, or a member the host
   allows, can press "Present to everyone", and it is rate-limited. A member who has not typed in
   the last few seconds joins at once; a member who is typing gets a "Join" toast, by the same
   `myEditAt` rule Bring everyone already uses (design note §12.3). Opening Present for yourself
   stays a solo action. *(Round 2 said "everyone joins at once" from any member; the trio showed
   it was a griefing channel and that a typist's keystrokes would fire Present's shortcuts.)*
6. **Narration rides the call; clips go direct.** Members on the call hear the presenter's
   narration mixed into the presenter's call audio, so no speaker plays it twice and nobody's
   mic is turned down. Members off the call get compressed clips straight from the presenter on
   their own rate-limited channel. No swarm. *(Round 2 said clips from any holder with a hash
   check; the trio showed the gain at four members is small and the surface large, §9.)*
7. **Show me plays on every screen at once.** The teacher presses a tour, and every member's
   Studio plays the same tour at the same moment, with no extra taps (§7.5). *(Round 2 said "a
   temporary copy" of the shared deck; the trio showed the only tour starts by creating a new
   deck, which ends the session.)*
8. **Pointers are always shown, with a switch.** "Show my pointer" in Your settings, on by
   default.

## 6. The safety model — the receiver decides, and every message has a named sender

Roles are cooperative in a peer-to-peer mesh (design note §5.4): a modified client can send
anything, and Tavola delivers a post from any admitted member, viewers included
(`tavola/session.ts:1012`). So every rule below is enforced by the **receiving** browser and
holds against a hostile peer, including the host.

1. **Remote input is display only.** No peer message becomes a DOM event or calls a Studio
   setter, except through rule 3.
2. **Every message type names who may send it**, checked on receipt against the roster, the way
   summon already counts only from the host:

   | Message | Sender |
   |---|---|
   | Look, Library records | The host |
   | Present to everyone, Show me start, transport | The host, or a member the host allows |
   | Narration clip | The current presenter |
   | Activity, pointer, AI activity | The member it describes |

3. **One closed allowlist of navigation intents**, validated against fixed enums on receipt: slide
   index, panel id, view (applied only while you follow that person); Present open or closed, a
   tour id from the shipped list, a transport position (applied as a room event, §5.5 and §5.7).
   Anything else is dropped.
4. **Never on the list:** file pickers, Library writes or deletes, import, export, downloads,
   clipboard, AI calls, keys, settings, mic and camera, opening a link or window, installing a
   plugin.
5. **Nothing reaches your storage without your click.** Library records and narration clips that
   arrive in a session are held in memory, under count and size caps (each records message replaces
   the last), and dropped when it ends. "Save to my Library" is a local action. (The deck text itself is the
   exception, as today: a guest's linked copy is saved, design note §5.5.)
6. **Nothing leaves your Library because of what a peer typed.** The host sends only the records
   the deck used when sharing started (the baseline). A record a peer's edit newly names asks the
   host first: "Amina's edit uses your saved palette 'Acme Brand' — share it?" The baseline is kept
   in the host's sealed save and handed to the heir, so a reload or a takeover cannot recompute it
   from a deck an attacker shaped; an heir starts from an empty baseline for its own records. The
   guard covers every name the host's browser resolves from local storage, not only the three in
   `deckPackages`: `asset:` photos (`StudioShell.tsx:2376`), zip plugins resolved by fence name
   (`:1266`), and code packages resolved by class name.
7. **No peer can spend your money.** Only the presenter synthesizes narration, on their own key.
   The narrated text is frozen when Present starts; an edit during the run re-quotes the cost and
   the presenter approves it. A per-run character budget caps the rest.
8. **Received bytes are bounded before they are parsed.** Tavola sets Trystero's
   `maxReceiveBytes` to 8 MB, two of its own `MAX_MESSAGE` (4 MB, `session.ts:181`), which drops
   anything larger anyway; Trystero's default is 256 MiB. The budget is per room for concurrent
   transfers, so two full messages can arrive at once. A clip's duration is checked against what its
   text length predicts, from the header, before `decodeAudioData`, because a 4 MB clip at 8 kbps
   decodes to about 800 MB of samples.
9. **Labels are local strings.** "Amina opened Library" is built from an enum and the roster
   name, never from text a peer sent. Names are deduplicated with look-alike characters folded,
   and room events are labeled by role ("Host: presenting").

## 7. How each piece works

### 7.1 Deck truth (slice 1)

As §5.1, §5.2 and §6 rule 6. Slice 1 ships in two parts: 1a the frozen look, 1b the CSS records
through the import gate.

**1a as built (2026-10-20).** `LiveController` freezes the look in `wire()` when it starts a session
(`freezeLook`: a built-in palette by name, anything else as null), keeps it in the host save (an
empty look as an explicit null, so a reload never re-freezes the palette of the moment), and
sends it in the `tip` post the host sends each admitted member 400 ms after admission, in the
`lines` reply to a member's `since`, and in the `sids` post to the heir. A member takes it only in
the `fromHost` branch of `onPost`, and only if `cleanLook` finds a built-in name and a mode. An
heir keeps the look it holds, so a takeover changes nothing, and a newcomer admitted by the heir
gets the same look. The lobby names the frozen look, never the host's palette of the moment.
`LiveCollab.look` carries it to `StudioShell.tsx`, whose `preview` uses it in place of the
browser's palette and mode on every in-app deck surface (the focused preview, the map, Present,
the pickers, Read); `ownPreview`, without the look, feeds the Share sheet and the `.feybon`
packages, so export bytes do not change. The host is told a saved palette is not shared only when
the deck names no palette of its own.

Measured on real headless Chromium browsers, the real transport and WebRTC (2026-10-20, scripts in
PR #2810's comments). Steady state, two members: both slide frames read `indaco-dark`, background
`rgb(0, 29, 51)`, while the guest's own site stayed Cuoio light. Takeover, four browsers with four
site looks (indaco/dark host, cuoio/light, onyx/light, and a newcomer in cuoio/light): every frame
read `indaco-dark` before the host's tab closed, after the heir took over (about 42 s later), and
on the newcomer the heir admitted. The independent checker (tier 1) found five defects, all fixed
with tests: exports followed the session look (a saved-theme host's PDF lost its palette); an heir
holding no look re-froze its own palette on a reload; the host notice fired when the deck named a
palette; the lobby named the host's palette of the moment; and the docs said "no `theme:`" where
the frozen mode applies to any deck that pins no mode. Known and left: the preview renders once
in the member's own look before the session's applies (one extra frame, `sessionLook` state copied
in an effect).

**1b as built (2026-10-20).** The host's Studio passes the controller its own records the deck uses
(`LiveDeps.records`: saved palette CSS, saved finish recipes, custom layout names, from the same
`deckPackages` a `.feybon` file carries) and its saved site palette (`siteTheme`). The controller
shares a record only when its key (`t:`, `f:`, `c:` and a name) is in the host's shared set: the
deck's records when sharing started, plus each one the host shares from the Live panel. The panel
lists every record the deck uses that the session does not have ("Not shared yet", with a Share
button each, "Share name" for a layout), and the list stays until it is shared, so a missed
prompt never leaves a silent difference. A toast points at it once per record and says whether this
browser or someone else made the edit. A saved site palette is listed as the session look; sharing
it captures the palette (`lookTheme`), so the host changing its site palette later never takes it from
the others, and the sealed host save keeps it, the shared set and the look. An heir relays the
records it received and shares none of its own without a yes. A member takes a `records` post only
from the host: palettes pass `THEME_NAME`, the shipped names, a 128 K-character cap (768 K for all of
them, so a message stays under 4 MB) and `refuseImportedTheme`, with each verdict cached so a palette
sent again is not checked again; finishes pass `FINISH_NAME` and the shipped finish names and are
rebuilt with `coerceRecipe` and `generateFinishCss`; layout names join the member's lint and
Coach vocabulary, so nobody's editor offers to "fix" the host's class. A newer message stops an older
check at the next palette. Everything is held in memory. `StudioShell.tsx` renders with the records
(`renderThemes`, `renderFinishes`, the finish class, the lint vocabulary) while the Share sheet and the
`.feybon` packages read only this browser's Library (`ownPreview`, `ownFinishClass`,
`ownFinishExtraCss`, `exportExtraCss`), so export bytes do not change.

Measured on real headless Chromium browsers, the real transport and WebRTC (scripts in PR #2810's
comments). A host with a saved palette `acme-brand` (Onyx renamed) and a saved finish `linen` shared a
deck naming both with a guest whose Library was empty and whose site was Cuoio light: both slide
frames read palette `acme-brand`, background `rgb(255, 255, 255)`, class `finish finish-linen`, and the
guest's Library was still empty afterward. A host whose site palette was `acme-brand`, on an
un-themed deck: both frames read `cuoio-dark` (the default, in the host's dark mode) before Share and
`acme-brand` after, and the panel's list emptied. The list rendered at 1440, 820 and 390 px. The
adversarial trio (2026-10-20) found, and the commit fixes with tests: a test the first cut broke;
layout names sent without consent, so an editor could probe the host's Library; the shared site
palette dropping out when the host changed its site palette; a reload losing the look before the
Library loaded; shipped finish names accepted; a refused palette re-checked on every message; prompts
lost when one toast replaced another; and records re-sent on every keystroke. Held: no peer content
reaches a document except through the existing style sinks, which run `sanitizeStyleText`; records
are taken only from the host; members' exports and Library are unchanged.

**Slice 2 as built (2026-10-20).** Activity rides presence as a `doing` field (the open panel, the view,
and whether the person is presenting), which the receiving browser rebuilds through `cleanDoing` from fixed
lists, so a panel or view outside them never arrives. The AI Chat panel is never reported: while it is open,
the last other panel stands in, so opening Chat neither shows nor closes anything for a follower. "Show what
I'm doing" withholds the field at the one place presence leaves the browser (`setLocalStateField`); a
follower of someone who hides it keeps following their slide only, as with a hidden slide.

Follow mirrors the followed person's panel and view through `LiveHost.followDoing`, only where the shell says
it can (`canFollowDoing`: the desktop rail; a phone or tablet follows the slide and is never offered a Go it
cannot use). It never mirrors Fabricate, which is a workspace of one's own. It never moves someone who typed
in the editor in the last 2.5 s or has focus in another text field: they get one "X opened Coach · Go" per
burst of typing, and Go takes them wherever the person is when it is pressed, and only if they still follow
the same person. A panel or view change the follower makes stops following, as a slide change does.

*Amended 2026-10-21 (`2026-10-21-follow-over-tavola.md`).* Where a member is now travels as a declared **view**
beside `doing`: Tavola's Yjs adapter rebuilds awareness from a closed list of keys (panel, view, presenting,
asking, inspector, section, present, focus, shown, setupTab, changed), each a place from a fixed list, an
integer in a range, or a flag. `doing` is still written for one release so a tab that has not updated follows
as before. The slide now goes through the same typing gate as the panel (it did not before: a leader changing
slides moved a follower mid-sentence). A follow ends, with a notice, when the person followed leaves; it does not
rebind to whoever takes their name and color (follow note §14).

Pointers ride a `ptr` post in slide coordinates. At most about ten a second leave a browser (the last
position wins); a held pointer is said again every 2 s; one arriving faster than 30 ms after the last move,
or a click faster than 150 ms after the last click, is dropped; a value outside 0..1 or a slide past 10,000 is
dropped; a pointer still for 6 s, or whose member left, disappears. A pointer names its slide, so a person
who hides their slide sends none. Touch sends nothing (a finger on the slide is a swipe). `LivePointers.tsx`,
loaded with the session, draws them in a `pointer-events: none` fixed portal clipped to the preview: it never
dispatches an event or scrolls; it draws nothing on a hidden or inert frame (a phone on its Source pane); it
measures the frame on each pointer, on resize and scroll, and every 500 ms for a zoom's transform; it honors
reduced motion, and a long name is cut to 12 rem.

Measured on real headless Chromium browsers: a guest read "Slide 1 · in Coach" on the host's row; following
the host opened the guest's Library when the host opened theirs, and kept following; the host's pointer at
slide (0.500, 0.400) drew on the guest's slide at (0.500, 0.400) with its click ring, and showed at 820 and
390 px on the Preview pane; a 390 px guest on the Source pane drew none. The adversarial trio found and the
commit fixes, with tests: a pointer naming a hidden slide; Follow pulling a follower out of Fabricate (losing
the work), moving them while typing, and closing their panel when the leader opened Chat; held pointers
vanishing, touch sent as clicks, a pointer left on a slide its sender left; a measuring loop every frame; a
flood of clicks past the gate; dead Go toasts on phones; a pointer drawn over a phone's editor; and two tests
that could not fail (each now fails when its guard is removed).

### 7.2 Present together

**What travels is a transport, not pixels.** Captions and Guide derive from the deck plus a
position in time (`present-guide.ts`, `PresentCaption.tsx`, the Cadenza track). The presenter
publishes slide, build step, play or pause and track position, stamped on the session clock
(`session.now()`, design note §5.7). Each member renders captions and Guide locally. A late
joiner or a returning phone gets a snapshot of the current transport on join, the way chat uses
`tip` and `since`. CC, Voice and Guide stay each viewer's own switches.

**Present opened by a room event takes no keys until you click into it.** Today Present's window
`keydown` handler has no editable-target guard (`PresentOverlay.tsx:1883`), so a member typing
when Present lands would fire `f` (fullscreen) and `s` (a Stage window). A member's Present moves
focus out of the editor and ignores the keyboard map until that member clicks it.

**iPhones need one tap to play sound** (`read-aloud.ts:950`, the stage unlocks only inside a
tap). A Present opened by a room event shows captions at once and a "Tap to listen" button.

**Prerequisite:** `followups.d/2704-p2-present-follows-the-hub.md`. Present seeds from an
authored-chunk index and drifts on heading-split decks, so a transport keyed by slide index would
put members on the wrong slide until 2704 lands.

**Slice 3, step 1 as built (2026-10-20): Present together, without narration yet.** The transport is
Present's own position (the rendered slide in its lens, the page of a split slide, the lens), not the
editor's chunk index, so it does not wait on `2704-p2-present-follows-the-hub.md`: every member renders the
same deck, so the same Present index is the same slide. The host's "Present to everyone" (the Live panel's
session menu) opens its Present, which reports each move (`presentTransport`); the controller posts a
`present` room event to everyone and a snapshot to anyone admitted meanwhile. A member takes it only from the
host, through `cleanTransport` (slide and page 0..10,000, a lens id of word characters), and ignores a
restart within 2 s. An idle member's Studio opens Present following it; a member typing in the editor or
another field gets "Sharmarke is presenting to everyone · Join". A Present the room opened blurs the editor
and ignores every key but Escape until the member clicks into it. Any move of the member's own detaches them,
with a "Rejoin" chip; the host's Stop, the host leaving Present, or a change of host closes the room's
Present. Measured on two real headless Chromium browsers: the guest's Present opened at the host's 1 / 7,
followed to 3 / 7, ignored an arrow key before a click, went to 4 / 7 on its own with "Rejoin" shown,
rejoined at 3 / 7, and closed when the host stopped. Narration (§7.3) is the next step; until then a member
follows with Present's silent caption cadence under their own control.

### 7.3 Narration — the presenter's voice, made once

- **Made once, on the presenter's key.** Feybon is bring-your-own-key, so a member without a key
  cannot synthesize at all; the presenter must. The money is small (Kokoro lists at about $0.62
  per million characters, `playground/tts-cost.js:16`, so a 20-minute talk of about 18,000
  characters costs about a cent), but it is still the presenter's, so §6 rule 7 applies.
  Rehearsed sentences come from the presenter's clip store (`narration-store.js`) at no cost, and
  `measureNarration` (`narration-bake.ts:573`) quotes the rest before the run.
- **Prepared before it plays.** `read-aloud.ts` synthesizes each sentence as it plays, so a member
  would trail the presenter by synthesis plus transfer time. Narrated Present together prepares the
  presenter's clips first; until they are ready, members get captions only.
- **Members on the call hear it through the call.** The presenter's Suono stage already routes
  the call send through a Web Audio graph (`gainStream`, design note §12.3); the narration is
  mixed into that send. One speaker path per listener means no echo and no mic ducking, and
  speech at call quality (Opus at about 32 kbit/s, roadmap §3.1) is clear. Whether the mix
  sounds right on a real call is UNVERIFIED and is slice 3's first measurement.
- **Members off the call get clips direct.** The clip store keeps what the engine returned, not a
  compressed copy (`narration-bake.ts:771-794`): Kokoro and Gemini return raw 24 kHz WAV, about
  7.7 times the size of the 64 kbps the bake writes (`lib/core/narration-encode.mjs:56`). So the
  presenter compresses each clip before sending (about 107 ms a sentence, `narration-bake.ts:794`)
  and sends it on its own Trystero action with backpressure on `bufferedAmount`. Today every post
  shares one ordered channel (`adapters/trystero.ts:174`), and a clip burst would stall edits and
  pointers behind it. Clips are addressed by content hash, served only from the current run's
  set, never by text key from the presenter's store (`voice-model.js:273-275` keys are plaintext,
  so serving by key would let a member probe the presenter's other decks).
- **Sync is at sentence boundaries.** Each member's captions and Guide follow that member's own
  audio. Bluetooth output adds a delay the page cannot measure (`read-aloud.ts`), so the target is
  the presenter-to-member lag, re-synced at each sentence, not a cross-member skew nobody hears.
- **Size, measured by arithmetic:** at 64 kbps a 20-minute talk is about 9.6 MB per member off the
  call. With at most three other members that is at most about 29 MB of upload for the presenter,
  only for members off the call.

**Slice 3, step 2 as built (2026-10-20): narration on the call, and a frozen deck.** Suono gains two calls:
`stage.tapPlayback()`, a live stream copy of every clip the stage plays (never a stream it amplifies), and
`gainStream(…).mix(stream)`, which mixes another stream into the shaped call send past the mic gain.
`read-aloud.ts` exports `narrationStage()`. While the host presents to everyone and is on the call, the
Studio taps that stage and hands the stream to `LiveActions.mixIntoCall`, which `LiveAudio.mixIntoSend`
applies (and re-applies after a microphone re-capture). Muting keeps the sent track open while something is
mixed and silences the capture track, so the narration still goes out while the presenter's own voice does
not. Only the presenter synthesizes. While presenting to everyone, the host's Present and a member's
room-opened Present render the deck as it was when the presentation started (`presentFrozen`), so an editor
can neither add to the presenter's bill nor shift slide indices under the followers; this stands in for
§6 rule 7's per-run budget, since the bill is then the deck the presenter started with.

Measured on two real headless Chromium browsers on a call (Chromium's fake microphone), with the host's mic
muted: the guest's inbound audio energy read 0.31/s with the host unmuted (the control), 0.0000/s muted with
no narration, 0.2404/s while a 3 s tone played through the narration stage, and 0.0000/s after it ended.
Compressed clips straight from the presenter to members off the call, and "Tap to listen", are built (step 3,
below). UNVERIFIED: whether browser echo cancellation removes the
presenter's local narration from their microphone; while the presenter is unmuted the others may hear it
twice, faintly.

**Slice 3, step 3 as built (2026-10-20): narration for members off the call.** A member hears the presenter's
voice from clips when the presenter has Voice on (the `present` post carries `v`) and the narration is not
reaching them on the call: they are off the call, or the presenter is. The member never calls TTS.
- **The member asks, the presenter answers.** A member's Present reads each sentence through `setRoomClipSource`
  (`read-aloud.ts`), which swaps the voice a read sees for a "room" voice: the real model's config surface with
  the read-along's routes to a synthesizer replaced (`synthOne`, `warm`, `summonDefaultVoice`; the export bake and the voice preview, which a person starts on purpose, keep their own). It asks the host (`cw`) for the
  clip named by the first 16 hex digits of the SHA-256 of the sentence's spoken text, asks again every 1.5 s up to
  ten times, and plays what comes back (`clip`). The source is set in a layout effect before the reader's own
  effects, so a read never captures the member's own key.
- **The host serves only what it holds.** `peekClip` (`voice-model.js`) returns a clip from memory or the clip
  store and never synthesizes, so a request cannot spend the presenter's key (§6 rule 7). The Present of a host
  presenting with Voice on registers a serve function that knows only the frozen deck's sentences by hash, so a
  hash from anywhere else, or a plaintext store key, finds nothing (§7.3's note on `voice-model.js:273-275`). It
  compresses (`compressClip`, mp3 at 64 kbps) once per hash and keeps the answer for the run. A hash the presenter
  has not made yet gets "not yet", and its own read-ahead usually has it by the next ask. The greeting and closing
  bookends are not in the set, so members read them as captions only.
- **Bounds (§6 rules 5 and 8).** A request is answered only while the host presents to everyone, only for the
  sentences of the slides around where the presenter is (one back, five ahead), one at a time, at most 4 a second
  per member, and a clip already sent to a member is not sent again for 8 s. A member accepts a clip only for a
  hash it asked about, only from the presenter, and only if its base64 is under what the sentence's length allows
  (24 KB plus 2 KB a character, at most 1.5 MB) before it is decoded. Then it reads the mp3's first frame header:
  layer III at 22.05 kHz or more and 24 kbps or more, and a length (bytes over bitrate) of at most a fifth of a
  second a character plus 4 s. The header check exists because a clip is bounded by its bitrate, not its bytes:
  1.5 MB at 8 kbps decoded to 25 minutes, about 265 MB, in a real Chromium. The type must be mp3 (the presenter
  never serves raw WAV, which is about 3 KB a character). A member keeps at most 96 clips and 24 MB, in memory,
  and drops them when the presentation ends; the decoded-clip cache key carries a per-run number, so audio from one
  run is never replayed in another.
- **How long a member waits for a clip.** The presenter packs one clip at a time and answers every other request with
  "still working"; a sentence its voice is still making gets the same answer. The others wait in line, in the order
  they were asked for. One not asked for again in the last 3 s is passed over: its member has the sound or left the
  slide. One that hangs is dropped after 30 s, so it does not silence the rest.
- **When a member stops waiting for a sentence:** after ten answers that there is no clip (the voice will not make
  this one); after 15 s with no answer (the presenter left, or their computer sleeps); or after 45 s in which no clip
  came for any sentence. A clip that comes starts all three again. The reader's own 90 s limit ends the wait for a
  stuck one.
- **What a waiting member sees.** The ring round Play turns and a screen reader hears "Waiting for the sound". On a
  full screen, a wait longer than 1.5 s brings the faded controls back, so the ring is seen. Once a sentence is given
  up, its caption goes on without sound, and a clip that comes later is dropped. The time waited is not counted as
  time read: counted, the sentence after a given-up one would already be over, and the reading would stop there.
- **Own channel: not built, and the note's premise was wrong.** Trystero 0.26 sends every action over one data
  channel per peer, already applies `bufferedAmount` backpressure to each frame, and the receiver takes one large
  transfer per sender at a time across all actions. A second action would not have stopped a clip from queuing
  an edit behind it. What bounds the stall instead is that clips go one at a time, on request, a sentence ahead of
  where the member is (about 40 KB each).
- **Tap to listen.** A member who joined mid-slide has Voice muted; the Voice button reads "Tap to listen", and the
  tap unlocks the audio stage inside the gesture (the iPhone rule). A listening member's Present starts each slide
  the presenter reaches, once, and never advances, so it cannot detach them.
- **Captions** follow the member's own audio sentence by sentence, as the note's sync rule says. A caption
  transport on the session clock is not needed for that and is not built.

**Slice 3 hardened by its trio (2026-10-20).** The checker reproduced one real defect in a test: a member's
Present stays mounted after its first open, and the open transition moved through the detaching setter, so
every presentation after a member's first showed "Rejoin" on their own slide. Opening now moves without
detaching, and `studio.present-live-follow.test.tsx` reopens it (the test fails with the old line put back).
The rest, each fixed:
- **Where a start lands.** The host's start waits for its Present's first report (at most 600 ms), so
  members no longer open where the last presentation ended. It goes out again just past a member's 2 s
  restart window, so a host who stops and starts quickly still brings everyone back.
- **Fast steps.** A run of steps sends at most one position per 100 ms, and always the last.
- **A short drop.** A presentation ends for members only when someone else hosts, not when the host is
  briefly missing from the roster. A stop right after a start shows no toast.
- **One way to close.** Every close of Present (its Exit, Escape or Cancel on the loading screen, the room
  ending it) clears the room's hold and stops the host presenting to everyone; the loading screen's two
  exits used to skip that.
- **A member's own Present** is never taken over; the Live panel offers to join.
- **A member who joins mid-presentation** freezes the room's deck once it is bound, not the deck their
  browser had open.
- **Keys.** A swallowed key is also `preventDefault`ed, so a space cannot scroll the page underneath.
- **Views the member's deck cannot show.** The chip says so instead of "Following".
- **Split slides.** A page step no longer paints page 0 for a frame.
- **The call mix.** `unmix` removes only its own meter, and a re-capture starts un-ducked.

Left as designed: pressing Play while following runs the member's own copy, so its first advance detaches
them, like any other move of their own.

### 7.4 Why the swarm was cut

Round 2 asked for clips shared by any holder, like BitTorrent. The trio showed: a session holds at
most four people, so the saving is at most two copies of the narration (about 19 MB in 20 minutes,
about 0.13 Mbit/s); the hash check exists only to make relaying safe; holders serving from their
store become an oracle for other decks' sentences; and every new binary request protocol is another
surface for oversized or slow messages. The call mix removes most clip traffic anyway. If sessions
grow past four (roadmap §2, an SFU), revisit it there.

### 7.5 Show me on every screen at once

The teacher presses a tour. Their browser sends one room event: the tour id, from the shipped list
(`tours/index.ts`), and a start time on the session clock. Every member's browser runs that tour
itself, at that moment.

- **On a local practice deck.** A session-mode tour binding replaces the steps that would leave
  the session or touch shared state: `createFirstDeck` (`tours/tour-kit.ts:93`) opens a local,
  unsaved practice deck instead of a real one, so the session's deck binding
  (`live-controller.ts:1176`) never sees a deck switch; typing goes to the practice deck, never
  `Y.Text('source')`; the palette and mode the tour sets (the `applyPalette` and `toggleMode` bindings, restored at
  `use-studio-demo.ts:178-179`) are left alone,
  because the look is frozen (§5.1); the deck menu, Share and the Architect are not opened.
- **Why this is safe** although a peer starts it: the tour is code that ships with Feybon, the
  message carries only an id from a fixed list, and the practice deck is thrown away at the end.
  The real deck, the session and each member's Library are untouched.
- **Every screen in step.** Each member's Vetrina run follows its own layout, so a phone gets the
  phone storyboard. The run starts at the same session-clock time; a member who clicks takes over
  their own run only (Vetrina's take-over rule), and the others continue. iPhones show captions and
  "Tap to listen".

**Slice 4 as built (2026-10-20).** The host presses a tour in the Show me menu, the palette or the welcome
banner, and the controller posts one `tour` room event: the tour's id and a start 700 ms ahead on the
session clock. Members take it only from the host and only for an id in `TOURS`; a second start within 5 s
is dropped. An idle member starts at that moment (clamped to at most 3 s of waiting); someone typing gets
"Sharmarke is showing “First look” · Watch" instead. The host starts at the same moment. Alone in a session,
or as a member, the button plays the tour on this screen only, in the same practice mode.

The practice deck is an overlay, not a deck switch. `startPractice` keeps the shared text aside (`real`) and
blanks `source`, and the editor drops the session binding, so the tour's typing lands in a local text the
session never sees. While it runs:
- the controller is handed `real`, never the practice text, so nothing is pushed into the shared document;
- remote edits update `real`, not the screen;
- every save writes `real`, so the practice text is never stored;
- the records the session shares are held as they were;
- the header names it "Practice deck";
- the tour leaves the look, Present, the deck menu, Share and the Architect alone.
Ending the tour by completing it, by Exit or by a click restores `real` and re-binds the editor, which
reseeds from the shared text. A session that ends mid-tour stops the tour first. This also fixes a defect
the solo tour had in a session: it asked "End the live session?", and on No went on typing into the shared
deck for everyone.

Measured on two real headless Chromium browsers at 1440 px (`.scratch/live-repro/slice4.mjs`):
- the tour started on both screens 26–131 ms apart across four runs;
- 30 s in, both screens showed the tour's "Q4 Board Update" practice deck, and no key in the host's
  storage held the practice text;
- after the tour, both editors held the shared deck byte-identical to before (1,696 characters), both
  members were still in the session, and an edit from the guest reached the host.
- with the guest on a 390 px phone (the controlled typing path), the same held: the tour started 112–146 ms
  apart, the shared deck came back byte-identical, and an edit from the host reached the phone after it.

The first browser run caught a wiring defect the unit tests could not: `use-live-session.ts` builds the
controller's host callbacks field by field, and `startTour` was missing.

**Slice 5 as built (2026-10-20): AI activity and share (§5.3).** Three pieces, and none sends a key, a
model, a cost or a prompt the owner did not share:
- **"Asking the AI."** `ArchitectChat` reports only whether a turn is in flight (`onBusyChange`). The Studio
  passes it to the session as `asking`, a boolean in the `doing` presence field, and the people list reads
  "asking the AI".
- **"Amina applied an AI edit to Slide 2."** Each AI apply path (a chat edit, one fix, fix-all) compares
  the deck before and after (`changedSlides`). It sends the changed slide numbers as a note on an ordinary
  chat line, which the host numbers and relays under the sender's name. A tour's practice deck reports
  nothing.
- **Share a turn.** In a session, each finished AI reply has "Share with the session". It sends that turn's
  question and answer as a note, shown to everyone as a card.

A note is plain data: a kind from a fixed list, slide numbers (whole, 1 to 10,000, at most 12), or two
strings capped at 600 and 4,000 characters. The host drops a `say` whose note is malformed, and every member
drops a relayed line whose note is malformed (`cleanNote`). The panel writes every word around the data and
renders the strings as text.

Measured on two real headless Chromium browsers, with the guest's AI mocked at the endpoint (HARD RULE
#24; `.scratch/live-repro/slice5.mjs`):
- the host's people list read "asking the AI" while the guest's turn was in flight, and cleared when the
  reply came;
- applying the edit put "Amina applied an AI edit to Slide 2" in the host's chat, and the host's deck held
  the edited slide;
- Share put the turn on the host's screen as a card;
- the mock key never appeared on the host's screen;
- the notes rendered at 1440, 820 and 390 px, with no sideways scroll.

**Slice 6 as built (2026-10-20): comments.** The owner's answers (2026-10-20): comments written in a session
go to everyone; ones written before it stay their writer's until they share them; anyone resolves; only the
writer edits or deletes, and the host can delete any.
- **The host decides.** A comment travels through the host like a chat line. A member sends `cmt`
  (add, resolve or delete); the host checks it and sends everyone `cmtset` (the comment as it now is) or
  `cmtdel`. Members take comment messages only from the host. A newcomer gets every shared comment in
  chunks of at most 1.5 MB.
- **Who owns a comment.** `owner` is the writer's rejoin-token id. It is a SHA-256 hash of a secret, so it
  identifies the writer without letting anyone rejoin as them. It survives reloads and a takeover,
  because every member holds the whole set.
- **The name on a comment** is always the host's roster name for the sender. Someone else's comment kept
  from an earlier session is shared as "Amina · shared by Sharmarke", so nobody can post under another
  name.
- **Copies stay.** `slide-comments.ts` keeps its localStorage store; shared comments are merged into each
  member's copy of the deck (`mergeSessionComments`), so they stay after the session ends.
- **Own actions reach the session** through a relay that the Studio sets only while bound
  (`setCommentRelay`). The comments UI hides Delete on a comment this person may not delete, and the
  store refuses that delete too.
- **Older comments** appear in the Live panel as "N comments only you see · Share".
- **Limits.** A body is capped at 2,000 characters and a session holds at most 500 comments. Anchoring
  is still by slide number (the comments note's known limit).

Measured on two real headless Chromium browsers (`.scratch/live-repro/slice6.mjs`):
- the guest's comment reached the host as "Amina" and stayed "You" on the guest's copy;
- the host's comment reached the guest as "Sharmarke";
- the guest had no Delete on the host's comment, and had one on its own; the host had Delete on the
  guest's;
- the guest resolving the host's comment showed resolved on the host;
- the host deleting the guest's comment removed it from the guest's copy.

**Slice 6 hardened by its checker (2026-10-20).** The host's checks held against forged posts, and the
owner id survived a host reload, a takeover and an old host rejoining. The checker confirmed three defects
on members' own copies, each fixed with a test:
- **Taking over a comment by reusing its id.** A member re-adding the id of a comment everyone held from an
  earlier session could rewrite it on every copy, then delete it as its new owner. Each copy now
  stores the owner it came with. `mergeSessionComments` changes or removes a held comment only under that
  owner, and a comment never shared only under this browser's own share. A deletion names the owner the
  session knew.
- **"Shared by" cut off.** The host joined the writer's and the sharer's names into one label, and
  receivers cut it at 40 characters, dropping the sharer. They are two fields now (`author`, `sharedBy`),
  each a name of its own.
- **"You" over someone else's name.** Sharing another person's old comment relabeled it "You" on the
  sharer's copy. Only a comment this person wrote reads "You".

Also fixed:
- A comment action taken while the host is away is kept and sent when the host is back.
- The sealed save's two budgets (chat, comments) are 800 KB each.

Left as is:
- Sharing someone's old comment makes the sharer its owner in this session, so the sharer, not the
  writer, may delete it.
- A viewer's Resolve stays on the viewer's own copy.
- Once a session holds 500 comments, more are dropped without a word.

**Slices 4 and 5 hardened by their checkers (2026-10-20).** One checker per slice, at the owner's word.

Slice 4. The checker found no path from the practice deck into the shared text or the saved deck. It
confirmed two timing defects, both fixed with tests:
- A tour started while the host presents to everyone now waits (`presenting`), and a tour reaching
  someone watching a presentation asks first.
- The host keeps the members' 5 s restart window (`wait`).

It also raised four likely defects, each fixed:
- Present freezes the shared deck, never a practice one: the freeze waits for practice to end, and a
  room Present ends a running tour first.
- When a session ends mid-tour, the editor rebuilds (`editorEpoch`), so Undo cannot bring the practice
  text back.
- `practiceRef` now changes at once in `start` and `end`, so an edit arriving in between goes to the
  right text.
- Presence keeps the shared deck's slide and count during practice.

Slice 5. The checker found that no key, model or cost leaves, that no prompt leaves without a click, and
that forged notes are dropped. It confirmed three defects, each fixed:
- **History past the 4 MB message limit.** 160 shared turns made a newcomer's history 4.4 MB, and the
  newcomer got no chat. Every message carrying history (`lines`, `handback`) now keeps its newest lines
  within 3 MB, and the sealed save within 1.2 MB; a test fails with the budget removed.
- **Regenerate.** The new reply showed "Shared". Shared turns are now keyed by what they say, not by
  their place in the transcript.
- **Viewers.** A viewer saw a Share button that sent nothing; viewers no longer get one.

Smaller fixes:
- `changedSlides` names the first slide when one is added or removed, and says nothing when nothing
  changed.
- Duplicate slide numbers in a note are dropped.

Left as is: closing the AI chat mid-turn clears "asking the AI" while the request keeps running.

### 7.6 Pointers and actions

Pointers are not Vetrina cues: `stage.point()` is an eased glide for choreographed tours, and cues
call `reveal()`, which scrolls the page (`vetrina/stage.ts:1478`). A remote pointer is one plain,
absolutely positioned element per member, with `pointer-events: none`, drawn in Vetrina's cursor
style. It shows over a slide in slide coordinates; elsewhere it shows as a label on that member's
avatar ("in Library"). Updates ride a Tavola post at about 10 a second, with interpolation, and
never scroll. A click travels as an action name from an enum and shows as Vetrina's click ripple
plus a local label. Nothing a peer sends becomes a selector.

## 8. Slices

Each is one PR; 1 is a bug fix and goes first. Slices with a security surface get the adversarial
trio (HARD RULE #25, `engineering/orchestration.md` tier 2).

| # | Slice | Done when | Verify |
|---|---|---|---|
| 1a | The frozen look (§5.1) | The §3 reproduction, re-run, shows the same palette on both sides; two real browsers with different palettes and modes render pixel-equal previews of an un-themed deck, through a host drop and a takeover | Tier 1 checker; two-browser screenshots |
| 1b | Library records (§5.2, §6 rules 5, 6, 8) | A deck using a saved palette and finish renders pixel-equal; a guest who types a new private name gets nothing until the host agrees; code layouts fall back with a label | Adversarial trio; two-browser screenshots |
| 2 | Activity, wide Follow, pointers, sender rules and allowlist (§6, §7.6) | Rows show panel, view and presenting; Following mirrors them on desktop and follows the slide elsewhere; pointers draw at 1440/820/390; a forged post from the wrong sender or outside the allowlist does nothing | Adversarial trio; a test that replays forged posts; two-browser screenshots at three widths |
| 3 | Present together and narration (§7.2–7.3) | Host starts it; idle members join, a typist gets a toast; keys stay inert until clicked; the call mix and direct clips work; no member calls TTS | Adversarial trio; two-browser recording at phone and desktop width; the call mix measured on a real call. Needs 2704 first |
| 4 | Show me on every screen (§7.5) | A tour started by one member plays on every screen at once, and the shared deck is byte-identical afterward | Tier 1 checker; two-browser recording |
| 5 | AI activity and share (§5.3) | "asking the AI", the applied-edit line, a Share-a-turn card | Tier 1 checker; a grep shows no key or cost leaves the browser |
| 6 | Comments sync | Comments travel through the host, which holds who may resolve and delete (built; the comments note's `Y.Array` idea gave way to host authority, §7.5 "Slice 6 as built") | Two-browser run |

## 9. What the adversarial trio found (2026-10-20)

**Checker.** No gate rejects the note (`build:check`, `check-ownership`, lint, the follow-up and
US-English tests). It refuted four claims, all corrected above: clips are not stored compressed;
mic state is a post, not awareness; a session caps at four, not six; `deckPackages` is at `:3674`.
It found the tiers contradicted §6 on Present (now tier 4) and that security slices needed the
trio, not a single checker.

**Inversion.** "Uniform" had been read as "every screen does the same thing at once", which
undid the 10-06 rule that nobody is moved while typing. It showed narration fails silently on
iPhones without a tap, local playback beside open mics creates the echo it then tries to fix, the
swarm buys little at four members, the tour code cannot run on a shared copy, and Present's slide
index drifts on heading-split decks (2704). Each led to a change in §5 or §7.

**Red team.** §6 said what a message may do, not who may send it; the sender table is the fix.
It found: an editor could make the presenter pay for narration by churning text (§6 rule 7); a
4 MB clip can decode to about 800 MB, and `maxReceiveBytes` is unset (rule 8); Present opened by a
peer turns a typist's keys into fullscreen and window opens (§7.2); `sanitizeStyleText` lets a
peer's palette fetch (§5.2); the rule 6 baseline did not survive a reload or a takeover, and missed
photos, plugins and code packages; serving clips by text key would leak other decks; labels and
names could be spoofed (rule 9); Vetrina cues scroll the page (§7.6). Held: posts from strangers
and removed members are dropped, viewers' document updates are dropped, a peer cannot post under
another's id, and a deck `style:` with a remote `@import` is stripped (run).

## 10. What is not verified

**Cross-engine run (2026-10-20).** Every slice's two-browser script was run again with both members in
Firefox, and again with both in WebKit (Playwright's builds; `.scratch/live-repro/matrix.sh`). All five
scripts pass in both engines, with the same results as Chromium:
- the frozen look;
- Present together: follow, inert keys, detach and rejoin, a second presentation, a quick restart;
- Show me: the tour started 256 ms apart in Firefox and 399 ms apart in WebKit, and the shared deck came back
  byte-identical at 1,696 characters;
- AI activity, at 1440, 820 and 390 px;
- comments: names, delete rules, resolve and delete.

Narration on the call was measured with a Firefox presenter and a Chromium guest. With the presenter
muted, the guest received 0.0000/s without narration, 0.2994/s with it, and 0.0000/s after. Two things
had to be set up first:
- Firefox needed a sound device; the sandbox got a PulseAudio null sink.
- Firefox refuses to connect audio contexts that run at different sample rates ("not supported"). The
  call and the narration stage both open at the device's rate, so they match; they would differ only if
  the output device changed between the two opening. A failed mix then sends no narration and says
  nothing.

Still unverified:
- WebKit call audio: Playwright's WebKit cannot grant a microphone ("Unknown permission: microphone").
- Safari itself and a real iPhone.

- §3 item 1 is reproduced on two real Chromium browsers (§3). Items 2 and 3 are read from code
  only; slice 1b's test reproduces them with a saved palette.
- The call mix (§7.3), the iPhone tap (§7.2), and a Present opened by a room event on a phone have
  not run on a real device.
- The slice 3 call-mix runs used scratch scripts and a test tone on the narration stage. Narration for members off
  the call is run by `tools/live-narration-check.mjs`, which is committed: two real browsers over the public
  relays (Chromium, Firefox and WebKit, plus a 390 px guest in Chromium), the voice endpoint answered by a
  generated tone, narration synthesized from the shipped sample deck. The guest decoded non-silent audio from the
  presenter, followed to slide 2 and decoded its clips, and made no call to the voice endpoint. An analyser on the
  guest's audio destination read a peak of about 0.28 at the speakers in all three engines (the tone's own peak is
  0.277); Firefox needs a sound device, so the sandbox ran a PulseAudio null sink.
- The phone path, by emulation. `--iphone` runs the guest as WebKit with Playwright's iPhone 13 profile and takes the
  tap as a touch event; it passes. Playwright's WebKit does not enforce iOS's rule that sound starts only from inside a
  tap, so `--ios-gate` adds a page-side stand-in for the rule as `stage.ts` documents it: until a source is started
  inside a gesture, every started source is dropped. On the shipped code nothing is dropped and the output reads
  0.278 (the first in-gesture start is `unlock` called from the overlay's tap handler). With `unlock()` delayed in the
  built Suono file, 5 starts are dropped and the output reads 0.000, so the check can fail. This shows our code
  starts sound inside the tap under that rule. It is not Safari on a device.
- On the call. `tools/live-narration-call-check.mjs`: two real Chromium browsers (fake microphone) both on the
  call, the host muted (a muted sender keeps its track open, so the mix still goes out). The guest's inbound call
  audio energy was 0.0001 a second before the host played and 0.0524 a second while it narrated; the guest's Voice
  button was disabled (no second copy), and it decoded no clips and never called the voice endpoint. It does not
  hear:
  echo, the call mix and a real iPhone stay open (`followups.d/2810-p2-live-present-together-with-narration.md`).
- Known limits of the clip path, from the 2026-10-20 trio: it follows the presenter's position, not their
  playback, so a presenter who pauses does not pause a member, a replay of the same slide is not replayed, and
  a member re-syncs at slides, not at sentences, and a member who keeps their own key is never billed (a follower's warm-ahead is off, and its voice is muted unless it listens to the room); the greeting and closing are not narrated to members; a presenter
  who changes voice mid-run is heard in the old voice on slides a member revisits; two browsers must derive the
  same spoken text from the frozen deck (a locally missing palette can split it).
- The red team's findings on keys (§7.2), palette fetches (§5.2) and scrolling (§7.6) are reasoned
  from code, not run in a browser.
- Sending a deck's Library records costs bandwidth once per join; not measured.
- An heir holds the records it relays in memory only, so an heir that reloads has none to relay and
  its newcomers see fallbacks; members already in keep theirs.
- Read · Article renders the session's records like every in-app surface, so printing it from the
  browser carries the host's palette, unlike an export. Left as is: it is a reading view, not an
  export, and the exports are what §5.1 keeps to each member's own Library.
- A shared AI turn stays in the session's chat like any line: it is kept in the host's sealed save
  and handed to people who join later. Sharing it cannot be undone.
- Show me together (slice 4) has not run on a real phone, only at phone width in Chromium.
- The away-queue for comment actions is read from code, not run: the harness has no way to make the host
  briefly absent.
- Custom layouts still fall back (their code is not shared); a member is told once, by name.
