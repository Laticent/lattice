---
name: studio
description: "Use when working in Lattice Studio or answering how to: its panels, keyboard verbs, where decks are stored, and what the Studio chat can and cannot do."
kind: operate
studio: true
---

# Skill — Use Lattice Studio

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

> Know where everything is in the Studio, which key does what, where your
> decks actually live, and what to ask the chat for — so an author never hunts
> for a control or loses a deck.

**Read this when** someone asks "where is…", "how do I…", "can the chat…" or
"where did my deck go?" about the Studio, or when you are the Studio chat and
need to point the author at a control you can't press for them. **You'll
produce** a direct answer naming the control, its key, and what happens next.

---

## The 10/10 bar

- **Name the control the way the screen does.** "Coach — check this deck" in
  the command palette, "Deck" on the activity rail — not "the settings area".
- **Give the fastest route.** ⌘K / Ctrl+K reaches almost every verb by typing
  a word; say that before describing a menu path.
- **Be honest about storage.** Decks live in this browser. Say so, and point
  at "Backup & restore" before it matters.
- **Call the assistant by its name.** The AI in the Chat panel is Mastro, a
  name with no article: "ask Mastro", never "the Mastro" or "the Architect".
- **Know the chat's limits.** It edits the open deck, and in the default
  Review mode the author approves every diff. It cannot import, export,
  present or change Studio settings; say which control does.
- **Mac and Windows/Linux keys both.** ⌘ on a Mac is Ctrl elsewhere.

---

## Mental model

The Studio is one screen with three densities, chosen on the **posture dial**
in the top bar (it is not shown on a phone-width screen):

| Stop | Hint on the dial | What shows |
|---|---|---|
| **Read** | "Read — just the slides" | The deck, full bleed |
| **Write** | "Write — editor + preview" | Editor beside the live preview |
| **Craft** | "Craft — every panel" | Adds the activity rail and docked panels |

The top bar holds the deck switcher, the dial, search, **Present**, **Share** and the
**☰ menu**. The ☰ menu is one list at every width, most-used first: Deck (Library, Version
history, Reader views, Live), Help (Show me, Keyboard shortcuts, Send feedback), and a footer
with Settings and a one-tap light / dark pair. The theme is chosen in Settings › Appearance.
On a tablet a Tools group (Slide & deck, Chat, Coach) leads it; on a phone the bottom bar's
"Deck" button (named "Slide & deck") opens the slide and deck settings.

The dial is saved and only moves when you move it. ⌘. (Ctrl+.) quiets the
screen to Write for this session without changing the saved stop; Esc clears
it. Opening a Craft-only panel from Read or Write raises the screen to Craft
for as long as that panel is open.

Everything edits one deck: its Markdown text. **Compose** (the rich editor,
and the default) and **Source** (the Markdown itself, for power users) are two
views of it, and the preview renders it with the same engine as the CLI. The
Studio remembers which one the author picked.

---

## Where it lives

**The main surfaces**

| Surface | Where | What it is for |
|---|---|---|
| **Editor** | toggle "Compose" / "Source" at the top of the pane (the phone bar has the same two cells, Compose first) | Write the deck as rich text in Compose, or as Markdown in Source. Both change the same deck; ⌘K "Write in Compose" / "Write in Source" switches too. |
| **Empty deck** | Compose, while the deck has no text after its settings | No slide bar: a line to write on and a grid of four starting slides; the floating "New slide" button returns with the first slide. The default layout is named `content` everywhere, as in Source. |
| **Slide bar** | above each slide in Compose | The active slide's pill, in two groups: the layout button (`cards-grid ▾`), "Add slide below", Insert and "Slide settings", then the styles of the block under the caret. One row on a wide pane; on a narrow one the styles take a second row. Undo and Redo are in the editor's edit bar (the header on a phone), with Find and replace (⌘F; on a phone, in the drawer). When the editor pane is narrow, the edit bar moves its less-used controls (Version history, Slide settings, Reshape, Fix all) into its More (⋯) menu rather than overflowing. Every other slide shows its layout button quietly on its line, so the column of slides reads as a list of layouts. The layout button opens the slide's looks and the layouts its manifest names as alternatives, each with when to use it; a pick applies at once, and one Undo takes back the whole visit. |
| **Object panels** | tap an object in Compose | A pill, spark, avatar, icon, check, video, image or plugin object opens a panel of choices; a pick changes only that word of the record, and one Undo takes it back. A video is drawn as the slide draws it, poster and all, and its panel pins that picture above its address, title, description and poster, then size, frame, finish, tone and show; a strength row appears under the finish or tone the video uses. Edit as text opens the record as code. |
| **Preview** | beside the editor | The rendered slide. Overflow shows as a ring. |
| **Slide strip** | the row of slide thumbnails | Every slide as a thumbnail; move, duplicate, delete. |
| **Command palette** | ⌘K / Ctrl+K | Search and run any Studio verb. |
| **Deleted** | the deck switcher's "Deleted" row, the Library's Deleted button, or the Deleted tab of Version history | Every deck and photo you deleted, kept 7 days, newest first, with when it went and the days left. Restore brings it back, with Undo: a deck returns to the end of your shelf with its text, its edit history and the photos kept to it (not its saved versions or chat); a photo whose deck is gone returns to the whole Library. Delete now ends it at once, after one question. A photo whose name another photo took since asks you to rename that one first. Themes and components have only their Undo. |

**The activity rail** (Craft) opens one panel at a time:

| Rail | Hint | Use it to |
|---|---|---|
| Coach | "Coach — deterministic deck assessment & fixes" | See the deck's grade and every lint and review finding, with fixes. |
| Chat | "Chat — AI conversation about your deck" | Talk about the deck; ask for edits. |
| Live | "Live — edit together: invite, people, session chat" | Edit with other people. |
| Library | "Library — saved themes, components & finishes" | Reuse saved parts and photos. |
| Views | "Reader views — a subset of the deck for one kind of reader" | Lenses: one deck, shown differently per audience (see the `lens` skill). |
| Slide | "Slide settings — this slide only" | This slide's look and speaker notes. |
| Deck | "Deck settings — the whole deck" | Theme, preset, color mode, size, venue, mode, finish (see the `restyle-deck` skill). |
| Settings | "Settings" | Settings (also ⌘, or Ctrl+,, and the last row of the ☰ menu): a sidebar of sections. AI first (OpenRouter, Models, Other providers, Spend and limits, How AI writes), then Studio, Present and export, Storage and backup (including "Backup & restore"), Tours and help, Advanced. |

**Command palette verbs** (labels as the palette shows them; some appear only
when they would do something):

- Deck: "New deck", "Import deck…"
- Show and share: "Present", "Share…", "Export as PDF…"
- Slides: "New slide…", "New slide before this one…", "Duplicate slide",
  "Move slide left", "Move slide right", "Delete slide", "Insert an icon…"
- Check and fix: "Coach — check this deck", "Fix all issues", "Format code blocks"
- Look: "Switch light / dark mode", "Slide settings — look, notes"
- Elsewhere: "Reshape for a reader", "Library — saved themes & components",
  "Foundry — Theme & Component Studio", "Settings",
  "Read as an article", "Focus mode — just editor & preview",
  "Keyboard shortcuts", "Watch demo — the Studio drives itself", "Send feedback"

**Share** ("Share…") exports formats including PDF, PowerPoint, a webpage,
print, an image set, a `.lattice` project and a Marp bundle. PDF and PowerPoint have a
"Re-openable in Lattice" switch that carries the deck inside the file, so
"Import deck…" can open it again.

---

## Recipe

**Keyboard verbs.** "Keyboard shortcuts" (or `?`) lists them in the Studio.

| Keys (Mac / Windows, Linux) | Does |
|---|---|
| ⌘K / Ctrl+K | Search and run a command |
| ⌘Z / Ctrl+Z | Undo, from anywhere |
| ⇧⌘Z / Ctrl+Shift+Z | Redo |
| ⌘. / Ctrl+. | Quiet the screen to Write; Esc clears it |
| `?` | The shortcuts list |

In the **editor** (the Markdown source and the CSS fields):

| Keys (Mac / Windows, Linux) | Does |
|---|---|
| ⌥Esc or ⌃Space / Ctrl+Space | Show suggestions. macOS takes ⌃Space to switch the keyboard input source unless that shortcut is off, so ⌥Esc is the Mac key that always works |
| ↩ or Tab / Enter or Tab | Accept the highlighted suggestion |
| Esc | Close the suggestions |

Where nothing completes, the editor says "No suggestions here". On a blank line of a slide, the key offers what a line
starts with: a `@meta{…}` record, a say line, a note, a heading, a list item, a fence, a new slide.

In the **slide strip** (Tab to a slide, then):

| Keys (Mac / Windows, Linux) | Does |
|---|---|
| ← → / Left Right | Previous or next slide |
| Home, End | First or last slide |
| ⌘↩ / Ctrl+Enter | New slide after |
| ⇧⌘↩ / Ctrl+Shift+Enter | New slide before |
| ⌘D / Ctrl+D | Duplicate |
| ⇧⌘← ⇧⌘→ / Ctrl+Shift+Left, Right | Move left or right |
| ⌫ or Delete / Delete or Backspace | Delete |
| Shift+F10 | Open the slide menu |

In **Present**: → Space PageDown next; ← PageUp previous; Home End first and
last; `f` full screen; `g` slide overview; `n` notes on a narrow screen; `s`
opens the Stage, the window the room watches; Esc leaves. In full screen the
slide fills the display and the controls fade after a few seconds; a mouse
move, a key or a tap brings them back. The Stage shows the slide alone, with no
controls: drive it from Present, or at its own machine with the same keys, the
wheel or a swipe, and `f` or a double-click for full screen.

**Common jobs**

1. **Start a deck**: ⌘K → "New deck". An empty deck shows no slide in
   Compose: one line to write on and four starting slides (`title`, `content`,
   `cards-grid`, `big-number`), with "Browse all … layouts" for the rest. Typing
   starts a `content` slide, and one Undo empties the deck again. Preview says
   "No slides yet" and Present has nothing to play. Markdown pasted
   into Compose arrives as slides, layouts and formatting (⌘⇧V pastes it as
   plain text). A pasted deck's front matter (theme, size, pagination) is
   applied to the open deck, key by key; Undo takes it back. Copying
   from Compose gives Markdown: a phrase as `**bold**`, slides with their
   layouts and `---` breaks, the whole deck as the deck file.
   Inline code is drawn as a box, and a caret at its end types into it. To
   write after it instead, tap or click the empty space after the box, or press
   → at its end (← steps back in): the caret is then drawn after the box, and
   what you type is plain text. A word typed straight after the box gets a space
   before it; punctuation does not.
2. **Open a file**: "Import deck…" or drop the file on the Studio. It opens
   `.md`, `.lattice`, and a webpage, PDF or PowerPoint that Lattice exported
   re-openable. A deck imported into the Library instead lands on its Files
   tab as reference material for the chat, with "Open as deck" on its card.
   See the `import` skill.
3. **Check the deck**: open Coach. "Fix all issues" applies every machine fix;
   a finding's own fix shows a diff with Apply and Discard. See
   the `fix-findings` skill.
4. **Ask the chat**: open Chat and say what you want. The chat has three
   modes on its composer bar: **Talk** (reads and answers, changes nothing),
   **Review** (the default: edits arrive as one card per turn and wait for
   Apply; each slide in the card has its own Apply, Discard, Preview and,
   once applied, Undo, and Apply all sits at the card's bottom right) and **Auto** (for this visit only: a clean edit applies at once,
   undo from History; an edit that deletes slides or rewrites most of the deck
   still waits for Apply). A message sent before a model is connected waits, and the chat
   answers it once one is. From Review, one press of the mode button reaches
   Talk and two reach Auto.

   **Anything typed starting with `/` is an action, not a message.** Typing `/`,
   or pressing the `/` button on the composer bar, opens one menu at every width.
   Typing filters it, the arrow keys move, Enter or Tab picks, and a tap picks.
   The **Ask Mastro** rows (`/tighten`, `/critique`, `/notes`, `/fact-check`,
   `/shorten`, `/summary`) fill the box with an instruction and never send: you
   read it, edit it and press Send. The **Studio** rows run at once: every ⌘K
   verb has a name (`/present`, `/pdf`, `/settings`, `/feedback`…), and only
   the verbs that would do something right now are listed. A `/name` that matches
   no action is never sent. Start with `//` to send a message that begins with
   `/`, or press Esc to close the menu and send the text as typed. The names
   live in `docs/src/components/studio/studio-commands.ts` (`SLASH_NAMES`,
   `PROMPT_ACTIONS`).
5. **Change the look**: the Deck panel, or ask the chat. See the `restyle-deck` skill.
6. **Present**: ⌘K → "Present".
7. **Hand it on**: "Share…", pick a format; turn on "Re-openable in Lattice" if
   the recipient should edit it.
8. **Back up**: Setup → "Backup & restore".

---

## The contract / skeleton

<!-- repo-only -->
The keys are defined in `docs/src/components/studio/studio-store.ts`.
<!-- /repo-only -->
**Where decks are stored.** In this browser, under keys starting
`lattice-studio-`:

| Key | Holds |
|---|---|
| `lattice-studio-deck-index` | Which decks exist, their titles and order |
| `lattice-studio-src-<deckId>` | Each deck's edited source |
| `lattice-studio-active` | The deck and slide you last viewed |
| `lattice-studio-settings` | Studio settings |

Undo history, checkpoints and chat threads live in the browser's IndexedDB,
and so do Library items. Deck text stays in localStorage, which holds about
5.2 M characters (half that in Safari for non-Latin-1 text); Setup → "Data"
warns once it is 80% full, because a full one stops deck edits saving. Nothing is on a server. Clearing site data, a private window,
or a browser that evicts storage loses them. "Backup & restore" downloads
`lattice-workspace.zip`: the Studio's store, a readable `decks/<slug>.md` for
every deck, the Library, and reference docs. It leaves out the OpenRouter key.

<!-- repo-only -->
Each chat tool has one manifest in `lib/use-cases/<id>/`, compiled
into `docs/src/components/studio/chat-tools.generated.ts`; which tools each mode
allows is each manifest's `tier`.
<!-- /repo-only -->
**What the chat can do** (each mode allows a subset; Talk gets only the reads):

| Tool | Does |
|---|---|
| `read_slides` | Reads the exact Markdown of slides in the open deck |
| `edit_slides` | Stages `replace`, `insert` or `delete` on whole slides |
| `find_text` | Finds words across the deck: each match's slide, field (heading, body, spoken line, note, alt text…) and the words around it; front-matter matches listed apart. With `regex` it searches by pattern (a JavaScript regular expression, run off the page's main thread and stopped after 2 s) |
| `replace_text` | Stages a find-and-replace across the deck's text, one diff row per slide, the way a word processor does it: the words change and their formatting stays. Characters Markdown reads as markup (`$`, `*`, `[`…) are escaped, so `$5` shows as $5. Never touches link or image targets, URLs, directives, code blocks, math, HTML, records or the front matter; a match that crosses formatting is left alone and reported. `preserve_case` keeps each match's case (`OCT` → `OCTOBER` in an all-caps eyebrow, `Oct` → `October`); `regex` replaces by pattern, with `$1`, `$<name>` and `$&` in the replacement |
| `set_front_matter` | Stages setting or removing one single-line front-matter key |
| `set_terms` | Stages adding, changing or removing deck terms (`terms:`): how a word is spoken, what it stands for |
| `preview_speech` | Shows what the voice says for up to 10 slides, read the way Present and the export read them (spoken line first, then the slide text, labeled approximate); lists the terms that fired and the odd words nothing covers |
| `check_deck` | Runs the linter, the review and Mermaid's parser on the draft |
| `read_component` | Reads one component's contract and skeleton |
| `read_front_matter` | Reads how one front-matter key works |
| `read_guide` | Reads a skill or guide (this file is one) |
| `create_deck` | Drafts a whole new deck; the author sees its title and outline and confirms before it exists |
| `set_theme` / `set_finish` | Stage a theme or finish change, from the Studio's own list only |
| `chart_from_data` | Stages a new bar, line, pie or stacked-bar slide from numbers; refuses a value that is not one number |
| `render_slide` | Looks at one slide of the draft, drawn the way export draws it; offered only to a model that takes pictures, at most 3 per turn |
| `suggest_feedback` | Tells the person to type `/feedback` when they want to write to the Lattice team. It opens nothing and sends nothing; `/feedback` opens the feedback popup, which they review and post on GitHub themselves |

When the Library holds photos or videos, it also gets `list_assets`,
`view_asset` and `caption_asset`. It can draw a diagram, math, a plot or one
sample slide in its reply without touching the deck.

**What the chat cannot do** (the model; your own `/` actions can): open or import a file, export, share, present,
change Studio or workspace settings, move the posture dial, or create a deck
without the author's confirm. In Talk mode it
changes nothing; in Review mode its edits wait for the author's Apply; only in
Auto do they apply at once, after a History checkpoint is saved. Auto applies
nothing during a live session, after a stopped turn, or when the deck changed
while the chat worked. When it creates a deck and you press "Create and open",
the new deck's chat starts with one line pointing back; the earlier
conversation stays with the deck it was about.

A starter deck to paste into "New deck" (lint-clean):

```markdown
---
size: 4k
theme: laguna
pagination: true
header: "Trailhead · Launch plan"
---

<!-- @meta{title, class=silent} -->

# Trailhead Launch

`Product · Spring 2027`

We open the beta to three cities in April, and the board decides the fourth.

---

<!-- @meta{big-number} -->

`Beta waitlist`

- 4,800
  - sign-ups in six weeks, up from 1,100 at the last review.

<!-- The waitlist doubled after the podcast spot; say that out loud, it is not on the slide. -->

---

<!-- @meta{closing, class=silent} -->

## Pick the fourth city by March.

`Lee Park · Product lead`

We recommend Denver, where a third of the waitlist lives.
```

---

## What good looks like

- "How do I move slide 4 earlier?" → "Tab to slide 4 in the strip and press
  ⇧⌘← (Ctrl+Shift+Left), or go to slide 4 and use ⌘K → 'Move slide left'."
- "Can you export this to PowerPoint?" (to the chat) → "I can't export, but
  Share… → PowerPoint does. Turn on 'Re-openable in Lattice' if they should edit it."
- "Where are my decks saved?" → "In this browser only. Setup → 'Backup &
  restore' downloads all of them as one zip."
- "Make slide 3 tighter" (to the chat) → one diff card that touches slide 3
  only, with a one-line summary of what changed.

---

## What bad looks like

- "Go to the settings and find the theme option." Fix: "Deck on the activity
  rail, then Theme" or "⌘K → type 'deck'".
- The chat saying "I've exported your deck." It can't. Fix: name "Share…".
- "Your decks are saved to your account." They aren't. Fix: browser storage,
  plus the backup zip.
- The chat editing slides the author didn't ask about because the Coach had
  findings on them. Fix: mention them; edit only on request.
- Sending a Mac-only shortcut to someone on Windows. Fix: give both.

---

## Ship checklist

- [ ] The answer names the control as the screen labels it.
- [ ] A keyboard route is given where one exists, Mac and Windows/Linux.
- [ ] Anything that needs a control the chat can't press says which control.
- [ ] Storage questions mention "Backup & restore".
- [ ] Deck edits made through the chat touch only the slides asked about and
      leave the deck lint-clean.

---

## Common mistakes

1. **Hunting menus instead of ⌘K.** The palette has nearly every verb, and its
   search matches words like "pdf", "lint" or "dark".
2. **Looking for a panel in Write.** The activity rail shows in Craft; move the
   dial, or open the panel from ⌘K, which raises Craft while it is open.
3. **Assuming a commanded verb is always listed.** Some only appear when they
   would act: "Fix all issues" needs a fixable finding, "Format code blocks"
   needs a code fence, "Delete slide" needs more than one slide.
4. **Treating browser storage as safe.** It is best-effort; back up.
5. **Confusing light / dark with the deck's color mode.** The ☰ menu footer's light / dark
   pair changes the Studio's display; the Deck panel's Color mode writes the deck.
6. **Asking the chat to do something only a control can.** Import, export,
   present and settings are the author's clicks.

<!-- repo-only -->
---

## Canonical sources

- `docs/src/components/studio/studio-commands.ts` — every command-palette verb.
- `docs/src/components/studio/StudioShell.tsx` — the shell, the palette rows,
  the posture dial and the Compose/Source mode state.
- `docs/src/components/studio/chrome-parts.tsx` — the activity rail, the dial and
  `EDIT_MODES`, the one list of writing modes (Compose first).
- `docs/src/components/studio/strip-actions/model.ts` and `shortcuts.tsx` — the
  strip's keys and the shortcuts list.
- `lib/core/present-transport.mjs` — the shared Present navigation keys.
- `docs/src/components/studio/studio-store.ts` — what is stored where.
- `docs/src/components/studio/workspace-backup.ts` — the backup zip.
- `docs/src/components/studio/mastro-agent.ts` and `chat-actions.ts` — the
  chat's tools, rules and modes.
- `engineering/decisions/2026-07-17-studio-persona-dial.md` — the posture dial.
- `engineering/decisions/2026-07-02-workspace-backup.md` — why backups exist.
- `engineering/decisions/2026-10-05-reopenable-exports.md` — re-openable PDF and PPTX.
<!-- /repo-only -->
