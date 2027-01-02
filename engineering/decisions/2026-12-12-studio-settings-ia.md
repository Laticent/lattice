---
status: in-progress
summary: The Studio settings panel, toolbar and hamburger menu grew by accretion, so OpenRouter sat below the fold, diagnostics filled the General tab and each screen width had its own menu. The owner picked a sidebar Settings window (macOS and iOS Settings style) grouped by goal with OpenRouter first and diagnostics behind Advanced, one name per panel, a toolbar cut from 12 controls to 8 and one hamburger menu at every width.
---

# Studio settings, menu and toolbar: one map, one name, one home

**Status:** design chosen by the owner, 2026-12-12 (command center session_015KSkL7fK1LjBYJLf3ic23e,
event b73e3009-7537-4735-9693-fe60f6438492: "build the sidebar settings layout"). Line `line:studio-ia`.
Proposal with mockups and before screenshots: https://claude.ai/artifact/QWfuzRnyaTM5Kcfui5Faan (private).

This note covers where things live. It changes no setting's behavior and no stored key. The AI rules
(connections, selections, uses) stay as `2026-11-08-studio-ai-routes-ux.md` defines them.

## 1. What was wrong (audited on the running Studio at 1440, 820 and 390 px)

1. The AI tab opened on three "Not set" model pickers. **Sign in with OpenRouter**, the one action that
   fixes all three, sat below the fold after the voice card. That contradicts the first-run rule in
   `2026-11-08-studio-ai-routes-ux.md` §3 ("one primary action, Sign in with OpenRouter").
2. OpenRouter looked like one key among four, although it is the only connection that serves chat, image
   and voice with one sign-in.
3. OpenRouter, three key providers and four on-device models shared one list. There was no way to look at
   one provider alone.
4. General had 13 sections: language and starting mode next to seven developer overlays, crash reports and
   performance mode. Diagnostics filled about 40% of its height.
5. Settings in the wrong place: slide search by meaning sat under AI › On-device but uses no model.
   Narration pace hid inside the voice card. PDF options sat in General, and export audio quality in AI.
6. One panel had three names: "Workspace settings" (menu), "Workspace" (panel title), "Setup" (Craft
   rail). On a phone, the bottom bar's "Settings" opened a different panel, the slide and deck Inspector.
7. Three different ☰ menus: the phone drawer, the tablet overflow and the desktop overflow each held
   different rows. At 1280 px and up the desktop ☰ repeated palette, light/dark and tours already in the
   toolbar.
8. Workspace settings had 7 entry points, Send feedback 4, palette 4. The phone header packed 8 controls
   into 390 px. Spend pointed at "Providers & keys below", a section that no longer existed.

## 2. The rules

- **Group by goal**: connect AI, look and feel, present and export, my data, help. Not by code module.
- **Most needed first.** OpenRouter, then models. Diagnostics last, behind Advanced. Defaults stay.
- **One name, one home.** "Settings" is the app's settings (gear, `⌘,`); "Slide & deck" is the
  Inspector. Each function has one home in the chrome, plus ⌘K. The ☰ menu is one list at every width.

## 3. Settings: a sidebar window

Desktop and tablet: a centered window, section list on the left, the chosen section on the right (macOS
System Settings). Phone: the list fills the screen and a tap pushes the section, with a back link (iOS
Settings). Providers use the same pattern one level down: the provider list, then one provider.

Opens on **OpenRouter** while no cloud route is connected, otherwise on **Models**, or on the section
the caller asks for (today's `scrollToProviders` becomes "open Settings at Other providers").

| Group | Section | Holds |
|---|---|---|
| AI | OpenRouter | sign in or paste a key; what it powers (chat, image, voice); balance |
| AI | Models | chat model, image reader, voice model |
| AI | Other providers | Gemini, Anthropic, OpenAI keys; This device models; list → one provider |
| AI | Spend and limits | balance, session spend, cap and alert mode, prompt caching |
| AI | How AI writes | standing instructions (cloud, on-device), suggest similar layouts |
| Studio | Appearance | palette, light/dark |
| Studio | Language and start | workspace language, starting mode |
| Studio | Editing | placement handles, callout grid, default reader views, slide search by meaning |
| Present and export | Narration | pace, fetch ahead, parallel requests, keep narration, cheapest voice |
| Present and export | Export | PDF writer, photo page format, overflow marker, audio quality for shared decks |
| Your data | Storage and backup | where decks live, backup and restore, clear by category, delete everything |
| Help | Tours and help | guided tours, install the app, keyboard shortcuts, send feedback |
| Advanced | Advanced | performance mode, crash reports, the diagnostic overlays (each only where available) |

## 4. Toolbar and ☰ menu

- Desktop header: mark and launcher, deck switcher, posture dial, search, **Present**, **Share**, ☰.
  The palette segment, light/dark toggle, tours button and feedback button move into ☰ (12 controls → 8).
- Phone header: mark, deck switcher, undo, redo, ☰. Light/dark and the gear move into ☰.
- ☰, the same list at every width: **Deck** (Library, Reader views, Version history, Live), **Look**
  (Palette ›, Light / dark ›), **Help** (Show me ›, Keyboard shortcuts, Send feedback), then **Settings ⌘,**.
  Where the Craft rail is not shown, a **Tools** group (Coach, Chat, Slide & deck) leads the list; where a
  control is inline in the header (Present, Share), its ☰ twin hides. One rule, not three menus.
- The Craft rail's "Setup" becomes "Settings"; the phone bar's "Settings" becomes "Slide & deck".

### As built (PR 2)

- One definition, two renderers: `docs/src/components/studio/studio-menu.ts` names the groups and rows;
  the tablet and desktop dropdown and the phone drawer both draw from it, and `studio-menu.test.ts` pins
  the order. Tools shows only on the tablet: the desktop has the Craft rail, the phone its bottom bar.
- Owner, 2026-12-13, on expert guidance (Material's drawer footer, macOS ordering, NN/g frequency order):
  - The footer is **Settings plus a one-tap light / dark pair**, pinned below the phone drawer's scroll and the
    last row of the wider menu. Settings comes after the everyday rows but never falls below the fold.
  - The palette is chosen only in **Settings › Appearance**, its one home; the Look group is gone.
  - Rows run most-used first (estimated; the Studio collects no usage data): Tools Slide & deck, Chat, Coach;
    Deck Library, Version history, Reader views, Live; Help Show me, Keyboard shortcuts, Send feedback.
- Show me drills in: the row swaps the menu's contents for the tours, with a Back row (a door in the phone
  drawer). Its last row, Lessons, drills in once more (2026-10-05-studio-lessons.md §Reach). Not Radix side submenus: their code ships in the eager chunk with the dropdown. The wider menu's
  body (`StudioMenuBody.tsx`) ships with the Studio (+812 B gz), so ☰ opens full on the first tap, even
  during startup. It used to load on first use, and on a cold iPad a tap showed nothing for 15 to over 30 s
  (#4169; owner, 2026-12-14: "A: ship it with Studio").
- `⌘,` (Ctrl+,) opens Settings, and the Keyboard shortcuts list names it.
- The phone bar's button is named "Slide & deck" but captioned "Deck": the full name wrapped to two lines in
  its 48 px cell and made the bar 13 px taller. It opens at deck scope, and the name contains the caption.
- Tours: the Welcome and Read tours point their palette beat at ☰. The Welcome tour's light-to-dark beat and
  its clip ("light or dark is one click") are gone. The Craft tour says "Settings" (re-recorded), and the
  palette lesson's fallback says palettes are in Settings › Appearance (re-recorded, owner-approved spend).

## 5. Rejected

- **Five tabs** (AI · Studio · Export · Data · Advanced in today's side panel): cheapest, but providers
  stay a fold-out list rather than master-detail, five tabs crowd a phone, and long scrolls remain.
- **Status home** (a tile dashboard, then drill in): friendliest first run, but one extra tap to every
  setting forever, and every tile needs a live status line to keep true.
