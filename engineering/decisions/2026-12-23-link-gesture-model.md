---
status: shipped
summary: >
  What a tap, click, hold, hover and key does to a link on each Lattice surface. Editors (Google Slides, Docs,
  PowerPoint, Keynote, Figma) show the link's address when it is clicked in EDIT mode and open it only on a deliberate
  step (Ctrl/Cmd-click, or the box's Open); in PRESENT mode every one of them opens on one click. Recommendation: the
  Studio editing preview follows the editors (one tap shows the address with Open; Ctrl/Cmd-click opens at once);
  Present and the exported player follow the slideshows (one tap opens). No double tap anywhere. Owner picked it
  2026-12-23: "Edit shows, present opens (Recommended)" (command center event 9e157334); one shared bubble look with #4352.
---

# Links on a slide: one gesture model for every surface

**Date:** 2026-12-23 · **Status:** shipped: picked by the owner ("Edit shows, present opens", event 9e157334, checked at the source) · **Asked by:** the owner, via the command center (event ed97b032): "i
don't know what is good? desktop and tablet/phone experience is different. we also don't want to cause click hell and
friction. let's think about what others do and what is considered safe/secure"

## What "editing" means here

"Editing" means the PREVIEW you watch while writing. Lattice has no visual editor. So a tap shows the address + Open
in the Studio's Preview pane AND in the docs Playground's preview, the same as each other. One tap opens in Present and
the exported player/handout. (Owner's pick, clarified through the command center, 2026-12-23.)

Cost note for the Playground: its preview frame takes clicks itself (frame-agents.mjs `linkGuardAgent` opens on one
click), so matching the Studio means its guard shows the same bubble instead of opening; scoped in the build.

## What others do

| Product | Edit mode: a click or tap on a link | Present / view mode |
|---|---|---|
| Google Slides | a link box under the text (address, edit, remove); it does not navigate [1] | one click opens [1] |
| Google Docs | a preview chip with the site's details; the title opens it [2] | (no present mode) |
| PowerPoint (desktop, web) | nothing; **Ctrl+click** opens, or right-click > Open Hyperlink [3] | one click opens; Tab moves between links, Enter follows [3] |
| Keynote (iPhone, iPad, iCloud) | a tap opens the link editor; a curved-arrow button marks a linked object [4] | a tap or click goes to the link at once [4] |
| Figma | a hyperlink on an object opens on click; **Cmd** held stops it, and users ask for click to stop opening by default [5] | prototype links fire on their trigger [5] |
| Safari and Chrome, plain pages | one click or tap opens; hover shows the address in the status bar; a long press (touch) shows a preview and a menu [6] | same |

Notion was searched and not confirmed (edit-mode click behavior); it is left out rather than guessed.

**The pattern.** Where a person is *making* the slide, a click means "this is the thing I am working on", so tools show
the link instead of leaving the page, and keep a one-step power path (Ctrl/Cmd-click). Where a person is *showing* the
slide, a click means "go", and every slideshow opens at once. No product uses a double tap for links: on a phone, double
tap is the system's zoom gesture.

## What counts as safe

- **The destination is never a surprise.** Apple's guidance puts a link's preview behind touch-and-hold (the context
  menu, which replaced Peek and Pop) [6]; browsers show the address on hover. Lattice already shows the real address on
  hover and hold, and the address it shows is the address it opens (content-policy `linkAddressLabel`, #4352).
- **The opened page cannot reach back.** OWASP and CWE-1022: a link that opens a new tab carries `noopener noreferrer`
  [7]. Lattice opens web links with no opener and no referrer on every surface (#4352, `link-open.mjs`).
- **Only safe kinds open at all**: a slide, `https:`, `mailto:`, `tel:` (owner, 2026-12-18; #4352).

A confirm step adds no safety on top of these three; what it buys is protection from an accidental tap while editing.

## The model

| Surface | Touch: tap | Touch: hold | Mouse: click | Mouse: hover | Ctrl/Cmd-click, middle | Keyboard |
|---|---|---|---|---|---|---|
| **Studio Preview pane, docs Playground preview** | the address with **Open**; Open opens | the address (#4352) | the address with Open | pointer + address | **opens at once** (any modifier: the power path); middle stays zoom | Tab to the link in the frame, Enter opens |
| **Present** (laptop, tablet, phone) | **opens at once** | the address (#4352) | opens at once | pointer + address | opens at once; middle stays zoom | Enter on a focused link opens |
| **Exported player, web page** | opens at once | the browser's own preview and menu | opens at once | the browser's status bar | opens at once (#4352) | Enter opens |
| **Stage** (audience screen) | nothing (#4352) | nothing | nothing | nothing | nothing | nothing |

Fewest steps where they matter: **one tap opens wherever a deck is being shown** (Present, the player, a page), as in
every slideshow. **Two taps, never a waiting window, where a deck is being made** (the editing preview), as in every
editor, with Ctrl/Cmd-click as the one-step path on a computer. No double tap. A swipe or pinch that starts on a link
never opens it (measured, 2026-12-20-preview-link-taps.md).

The bubble with Open is reachable without a pointer: focus moves to Open when it shows (a screen reader reads
"Link: <address>", then Open), Escape closes it and gives focus back, and any other key, such as an arrow that moves the
slide, puts it away, so Open never waits over a link that is gone (checker review of #4533). Page and frame decide show
or open by one predicate, `link-open.mjs` `tapShowsAddress`; a unit test holds the frame's copy to it.

## Recommendation and cost

**Take the model above.** It is the editors' rule in the editor and the slideshows' rule in Present, so neither
surprises: an author tapping around a slide to edit it never leaves the Studio by accident, and a presenter never has a
second step in front of a room.

Cost:
- **This branch (C3, feat/preview-links):** the Studio holder's tap shows the address card with an **Open** button
  instead of opening (link-press.ts: the card gains Open, which calls `openLinkHref` from its own click, so a popup
  blocker lets it through); Ctrl/Cmd-click keeps opening at once. Present keeps one-tap-opens (a per-host option).
  About 20 lines plus tests; no change to the gesture code or the measured bakeoff results.
- **#4352:** none required. Its hold bubble and the tap card should be the SAME bubble look with or without Open, so
  the two PRs agree on one component; that is a shared style choice, not new behavior.

If the owner prefers one rule everywhere, "one tap opens" (today's build) is the other coherent choice: fewer steps in
the editor, at the price of an accidental-tap navigation while editing.

## Sources

1. Google Slides link box (IU training; Computer Hope; Guiding Tech): https://ittrainingcontent.iu.edu/training/gslides/files/pc/working-with-hyperlinks.c.html · https://computerhope.com/issues/ch002343.htm · https://www.guidingtech.com/guide-to-adding-hyperlinks-in-google-slides-mobile-pc
2. Google Docs smart chips: https://support.google.com/docs/answer/13543219?hl=en · https://developers.google.com/workspace/add-ons/editors/gsao/preview-links
3. PowerPoint, open a hyperlink: https://support.microsoft.com/office/open-a-hyperlink-0c8d9839-e49c-461f-b6d9-49df0ce2c079 · https://thegeekpage.com/open-a-hyperlink-in-powerpoint-without-holding-down-the-ctrl-key/
4. Keynote links: https://support.apple.com/guide/keynote-iphone/tande32a1b86/ios · https://support.apple.com/ca-es/guide/keynote-icloud/gil594ec0d68/icloud
5. Figma hyperlinks: https://forum.figma.com/suggest-a-feature-11/hyperlinks-shouldn-t-auto-open-in-browser-by-default-43706 · https://forum.figma.com/suggest-a-feature-11/links-in-comments-should-be-real-links-34857
6. Apple HIG, context menus; WebKit link previews: https://developer.apple.com/design/human-interface-guidelines/context-menus · https://developer.apple.com/documentation/webkit/wkwebview/allowslinkpreview
7. OWASP reverse tabnabbing; CWE-1022: https://owasp.org/www-community/attacks/Reverse_Tabnabbing · https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/11-Client-side_Testing/14-Testing_for_Reverse_Tabnabbing · https://cwe.mitre.org/data/definitions/1022.html

Sources for Google Slides and Figma are third-party guides and forum posts (no official page found); Material Design
guidance was not checked.
