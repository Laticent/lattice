---
status: in-progress
summary: >
  The owner settled the names on 2026-12-06. Feybon is the brand and the product, and
  lattice.style is its site. Feybon Studio is the app in the browser, Feybon Studio Desktop
  is the desktop app, and Laticent is the company that makes them. Many live docs and the home page called the
  desktop app "Laticent"; this note corrects them, and a unit test keeps the old name out.
  Still open: whether "Feybon by Laticent" is used, and how lattice.style stands apart in search
  from an HR platform that shares the product's former name.
last-updated: 2026-12-06
companion:
  - ./2026-07-03-pwa-studio-identity.md
  - ./2026-11-17-site-discovery.md
---

# The names: Feybon, Feybon Studio, Feybon Studio Desktop, Laticent

## 1 · The names

| Name | What it is |
|---|---|
| **Feybon** | The brand and the product. Its site is [lattice.style](https://lattice.style). |
| **Feybon Studio** | The app in the browser, and the installed web app (`2026-07-03-pwa-studio-identity.md`). |
| **Feybon Studio Desktop** | The desktop app: Feybon Studio in a Tauri window, to be built in this repo under `desktop/` (on #2354). |
| **Laticent** | The company. It publishes Feybon. |

The product's name is also the engine's name in code and engineering docs (`feybon.css`, the
engine in `lib/engine`, the `feybon` command). Whether public text names the engine,
and how, is open (§4).

## 2 · Why this note exists

Three records disagreed:

- **The README** said Feybon is the product and called Laticent "the brand behind it".
- **About a dozen live records called the desktop app "Laticent"**: the home page footer ("Get an
  email when Laticent, the desktop app, ships"), the comparison page's roadmap, the
  introduction, the story page, CLAUDE.md, the README's repository list, a follow-up, a code
  comment in `lib/export/player-core.mjs`, and issues #3525 and #3527 (mirrored in `backlog.d/`).
- **The desktop PR's note** (`2026-09-24-feybon-studio-desktop.md`, which exists only on
  #2354, still open) quotes the owner asking for "Feybon Studio Desktop (official name
  unless you have better name)" and then records **Feybon Studio** on a recommendation. That PR never merged, so its
  correction of the "Laticent" lines never reached `main`.

The owner settled it on 2026-12-06: **"Laticent is the company. The desktop is called Feybon
Studio Desktop."** This overrides decision 5 in the 2026-09-24 note. #2354 adopts the name
before it merges: the window title, the installer name (`Feybon Studio_0.1.0_x64-setup.exe`
today) and `productName` in `desktop/tauri.conf.json`. The app ID `com.laticent.studio` is
unaffected.

## 3 · What changed

- The live files above now say Feybon Studio Desktop for the app and Laticent for the
  company. The README says "company" where it said "brand".
- `test/unit/tools/brand-names.test.js` fails when a tracked file outside the history
  (`engineering/decisions/`, `changelog/`) calls Laticent the desktop app.
- Not changed here: issues #3525 and #3527 still say "the Laticent desktop app". `backlog.d/`
  is generated from them, so the fix is an edit to the issues, which is the owner's call.
- Dated decision notes and changelogs keep their wording. They record what was true when
  they were written.

## 4 · Still open

- **TRADEMARKS.md** calls Laticent "the brand that publishes" Feybon. It is legal
  text, so whether it says "company" is the owner's call.
- **"Feybon by Laticent".** The owner is considering it as a way to name the company beside
  the product. Not decided.
- **Search.** An HR platform that shares the product's former name, at that name's `.com`, wins
  searches for that name. Every name a search engine reads on lattice.style gives that former name
  alone, not the full product name: the site title, the `og:site_name`, the schema.org `WebSite`
  name, the home page title and the web app's manifest `short_name`.
  The owner wants this worked through with care, starting from the home page messaging, so
  people find Feybon when they look for it. Markdown is not the focus. That work builds
  on this note, and nothing in it ships without the owner's sign-off.
