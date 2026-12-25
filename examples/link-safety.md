---
marp: true
pagination: true
header: "Lattice · links"
---

`Feature demo · links`

# A link goes to a slide, a web page, an email or a phone.

Every other address draws as plain text, the same in the preview, the player, the PDF and the PowerPoint file.

---

`Four kinds of link`

## Each of these opens the place it names.

- A web page: [Lattice on the web](https://example.com/lattice)
- An email: [team@example.com](mailto:team@example.com)
- A phone number: [+1 555 0100](tel:+15550100)
- Another slide: [back to the first slide](#1)

---

`Hover or press and hold`

## The real address shows before you follow it.

- Hover a link with a mouse, or press and hold it on a phone.
- The address in the tooltip is where the link goes: [the docs](https://example.com/docs).
- A link opens in a new tab, so the deck stays open behind it.

---

`Plain text, on purpose`

## These addresses are not links.

- An unencrypted web page: [an http page](http://example.com/plain)
- A text message: [send a text](sms:+15550100)
- A relative path: [another deck](other-deck.md)
- An address from raw HTML: <a href="ftp://example.com/files">an ftp folder</a>

---

`The linter catches this`

## Link text should name the place it goes.

- This link reads as one address and goes to another: [https://example.com/account](https://example.net/account)
- `lattice lint` flags it, so the author fixes the text or the address.
