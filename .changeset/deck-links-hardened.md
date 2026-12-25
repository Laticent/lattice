---
"@laticent/lattice": minor
"@laticent/calco": minor
---

Hardened deck links. A link now goes to another slide (`#id`), a web page (`https:`), an email (`mailto:`) or a phone number (`tel:`), and nowhere else. Any other address, `http:` and relative paths included, draws as plain text, the same in the Studio, the player, the PDF and the PowerPoint file. If your deck linked to an `http:` page, link to its `https:` address instead.

- **A link shows its real address.** In the exported player, the Playground and the presenter, hover a link and the tooltip shows where it goes, even when the author gave the link a title of their own. An international web address shows in the form the browser requests. On a phone, press and hold a link and a bubble shows the address, the same bubble in the Playground, the Studio's preview and Present; letting go opens nothing, and while your finger is down the page and the slide refuse to start a text selection, where the phone used to select the link's text, the whole slide or text nearby. (A tap on a link in the Studio's preview and Present still turns or zooms the slide; it does not open the link yet.)
- **A web link opens in a new tab, however you click it.** A plain, middle, Ctrl, Cmd, Shift or Alt click opens the page in a new tab that cannot reach back into the deck and is not told where you came from. A link to another slide, or to a heading on one, moves the exported player to that slide and scrolls a preview to it.
- **A video's watch link is always `https:`.** A `@video` written with an `http:` address links to the same page over `https:`, and so does its QR code.
- **`lattice lint` warns about a link whose text names a different address**, such as `[example.com](https://example.net)` (a new rule, `link-text-address`), **and about a link that will draw as plain text** (`link-refused`), so an `http:` or relative link never goes quiet in the room.
- **Lattice Studio Desktop is ready to hand a phone link to the phone app**, as it hands an email link to mail, once a surface in the app lets a link be clicked.
- **PowerPoint files keep their links.** The `.pptx` export used to drop every link. Links now click through in PowerPoint and Keynote, on the text in an editable file and over the picture in a picture-only one, with the real address as the tooltip. The PDF also links phone numbers now.
- **Calco** writes a run's `link` and a picture slide's `links` as click actions, and `readLinks` reads a slide's links in a page. The writer writes no address but `https:`, `mailto:` and `tel:`.
