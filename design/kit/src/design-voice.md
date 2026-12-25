---
name: design-voice
description: Use when writing any words a person reads in a product or its docs: headings that state the claim, active voice with named actors, concrete nouns, plain short sentences, American spelling.
---

# Voice: active, plain, short

Write so a junior engineer can act on it the first time.

## The rules

- **Lead with the answer.** The first line says what happened or what to do. Context follows.
- **Headings are complete claims.** "Exports finish in two seconds", not "Export performance".
- **Active voice, named actor.** "The build writes `dist/`", not "`dist/` is written".
- **Concrete nouns.** "The invoice", not "the item"; "three retries", not "several attempts".
- **Short.** One idea per sentence. Cut every word that does not change the meaning.
- **No jargon without a definition.** Name the exact thing to type or click.
- **A number beats an adjective.** "92 words, 22 over the limit", not "too long".
- **Labels are short.** A title is 10 words or fewer, a label 5, a status pill 1–2. For which words
  take capitals, see `design-style`.
- **American spelling everywhere**: color, center, gray, license, catalog, analyze. Never rewrite an
  external string (an error message, an API field) to change its dialect.
- **Number a list only when order or count matters.**
- **Say what is wrong in the reader's terms**, never in your tool's: "the button text is too light
  to read", not "contrast rule C-3 failed".

Sources: `engineering/house-style.md`, `design/editorial.md`.
