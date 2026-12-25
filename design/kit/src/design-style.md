---
name: design-style
description: Use when deciding which words take capitals (title case or sentence case) in buttons, menus, labels, titles and headings. Only capitals: for what the words say, use design-voice.
---

# Style: names wear capitals, sentences don't

Ask one question of every label: does it **name** something, or does it **say** something?

- **It names something: title case.** A command, a menu, a tab, a screen, a setting. "New Project",
  "Page Settings", "Color Mode". If "choose ___" or "open ___" reads well around it, it is a name.
- **It says something: sentence case.** It explains, asks, states or reports. "Delete this file?",
  "3 files selected".

When the two seem to clash, the table below decides. A toggle is also a setting, for example, and its row
says sentence case.

Why: a command's name is a proper name, like a street's. Capitals hold it together inside a sentence
("Choose Move Up to move it one place" needs no quotation marks), and on a screen they mark the things a
person can choose apart from the words that explain them. Grammar does not require it. It is a
convention, so apply it everywhere or not at all.

## The rule for each element

| Element | Case | Example |
|---|---|---|
| Button, menu item | Title | Save Changes |
| Tab, segment | Title | Recent Files |
| Name of a window, panel, app page or settings section | Title | Getting Started |
| Dialog title that asks | Sentence | Delete this file? |
| Heading in a document, slide title, chart title | Sentence | Exports finish in two seconds |
| Field label, setting you pick a value for, column head | Title | Color Mode |
| Choice in a list or radio group | Title | Match System |
| Checkbox or toggle label, always | Sentence | Show page numbers, Dark mode |
| Description, help, placeholder text | Sentence | Light, dark, or the same as your device. |
| Tooltip that names an icon, or an icon button's screen-reader name | Title | Version History |
| Tooltip that explains | Sentence | Shows every saved version. |
| Error, warning, message, notification | Sentence | We couldn't save. Check your connection. |
| Count, status, badge | Sentence | 3 files selected |
| Tiny label above a group | All capitals | RECENT FILES |
| Product, person | As its owner writes it | GitHub |

## How to write a name

- **Capitalize every word except the small ones**: a, an, the, and, but, or, nor, as, and prepositions
  of four letters or fewer (to, of, in, on, at, by, for, from, with, into).
- **Always capitalize the first and last word.** Save As, but Save as PDF.
- **Short verbs and pronouns are not small words.** Is, Be, It and My take a capital.
- **A word that belongs to the verb takes a capital.** Sign In, Zoom Out, Turn Off Captions. Test it:
  take the word away, and if the verb changes meaning, it belongs to the verb. Open in Browser keeps a
  small "in".
- **Capitalize both halves of a hyphenated word**: Full-Screen View. Not a small word, as in
  Right-to-Left, and not the word after a prefix, as in Re-enter Password.
- **Keep a name to four words where you can, and five at most.** A longer one is probably a sentence: shorten it, or move
  the rest into the description.
- **Never change someone else's name.** GitHub, iPhone, and a file the reader named stay as they are.

## All capitals

Only for a tiny label above a group, three words at most. Write the words normally and let the styling
make the capitals, so a screen reader gets words and not letters.

## Before and after

| Before | After | Why |
|---|---|---|
| New project | New Project | It names a command. |
| Sign in with Github | Sign In with GitHub | "In" belongs to the verb. GitHub spells its own name. |
| Export To PDF | Export to PDF | "To" is a small word. |
| Delete This File? | Delete this file? | It asks a question. |
| Changes Saved | Changes saved | It reports what happened. |
| Show Page Numbers (a toggle) | Show page numbers | It states something you turn on. |
| Choose How Your Page Looks To Readers | Page Layout | Too long for a name, so find the name. |

## In a sentence

- **A command keeps its capitals**: "Choose Move Up to move it one place."
- **The action does not**: the button is Sign In, and the sentence is "Sign in to continue."

## Limits

- **English only.** Other languages follow their own rules: German capitalizes every noun, and some
  scripts have no capitals. Never carry title case into a translation.
- **An existing product keeps its own convention** until its owner decides to change it. Match what is
  there; do not leave a screen half converted.
- **A tool can check only part of this.** It catches "Export To PDF". Telling a name from a sentence
  takes a person.

Sources: `engineering/decisions/2026-12-24-capitals.md`.
