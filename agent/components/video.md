# video

Each slide opens with its record, `@meta{layout=NAME}`, written inside an HTML comment.

> A video as a static, PDF-safe embed: a poster that links to the clip, a play badge, the provider's name, and a scannable QR to the same URL — never a live iframe.

**Function** imagery · **Form** canvas · **Substance** prose

**Tags** `visual` · `showcase` · `pitch`

Use to put a YouTube / Vimeo / TikTok / Instagram video on a slide. Because the deck renders to a static PDF (and the engine bars iframes), a `video` slide shows a POSTER with a play badge + provider label — the poster is a clickable link in the HTML/PDF — and, when you add the `qr` modifier, a scannable code the room can scan to watch. Two compositions: `companion` (a claim leads on the left, the clip proves it on the right) and `gallery` (a contained, matted exhibit). Author the clip as one `@video{"https://…", title="…", poster=…}` record on a line of its own (the video plugin draws it); the provider is auto-detected.

## Agent contract

**By venue** no count budget. The poster fills its box and scales, so no element count marks where it stops fitting.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `## ` heading | no | Optional heading — the so-what of the clip, not 'Video'. |
| `video` | a `@video…` line | yes | The clip, written as a `@video{"https://…"}` record on a line of its own. The video plugin draws the poster, play badge and provider label from that record; the layout adds the QR on a `qr` slide. |
| `caption` | a paragraph | no | Optional: the record's `title="…"`, shown under the poster. |

### Variant decision rule

- **default (no modifier).** A standalone video callout with no strong claim beside it — poster plus meta column, the simplest look.
- **`companion`.** A specific claim leads the slide and the clip proves it — text and poster split left/right.
- **`gallery`.** The video is more exhibit than pitch — contained on a matte the way a diagram or screenshot would be. The provider's badge sits on the matte's lower edge, so it stays with the frame when the poster is portrait or square (TikTok and Instagram thumbnails usually are).
- **`qr`.** The room should be able to open the clip on their own phones — combines with any other variant to add a scannable code beside the poster.

### Common mistakes

- **The clip is still a bare bullet, with `caption` and `poster` bullets beside it.** The bullet form is gone: the address comes only from your own `@video{…}` record, never from slide text. `lint:deck --fix` rewrites the bullets into the record (`video-bullet`).
- **Writing a second `@video{…}` expecting a second clip or a contact-sheet grid.** The layout seats one clip; the first record on the slide is the one it lays out, and the second is drawn below it and runs off the slide. `lint:deck` says so (`video-extra-record`); give each clip its own slide.
- **Reaching for the `video` slide just to show a clip inside other content.** A `@video{…}` record draws its poster on any slide, with the same frames, finishes and sizes as a picture. Use the `video` slide when the clip IS the slide: it seats the clip beside its heading and adds the `qr` code.
- **The address holds `=` or `,` unquoted (`@video{https://youtu.be/x?t=90}`).** Quote it: `@video{"https://youtu.be/x?t=90"}`. Segno names the fix.

## When to use

- **A clip makes the point better than a screenshot.** A product walkthrough, a customer testimonial, a demo reel — anywhere motion carries the argument. The slide shows a clean poster; the room scans the QR (or clicks it in the HTML/PDF) to watch.
- **The URL is all you have to write.** Write the YouTube / Vimeo / TikTok / Instagram link in one `@video{…}` record; the provider is detected and the QR is generated for you. Add `poster=…` only when you want a specific still (required for Instagram, whose thumbnails aren't fetchable).
- **Closing / hand-off slides.** A 'watch the full demo' or 'see the launch film' send-off pairs a poster with a scannable code the audience takes with them — the same pattern as the QR closing/divider variants.

## When NOT to use

- **Expecting it to autoplay in the PDF.** A PDF is paper — it can't play video, and the engine bars iframes for security. `video` is a poster + scannable link by design. If you need in-app playback, that's a separate interactive surface, not a boardroom deck.
- **A wall of caption.** The caption is one line — 'Scan to watch', a title, a runtime. If you're writing a paragraph about the video, put it in a `content` slide and drop the clip in as a supporting `video`.
- **A key insight AND a caption on qr, gallery or companion qr.** The poster shrinks to make room for a caption, so on `video` and `companion` both beats fit. The QR column and the gallery placard cannot give: with both beats `qr` fits under `claim-quiet`, `gallery` under `claim-hero`, and `companion qr` does not fit at all. The export says so and names the claim. Keep one beat there.
- **Instagram with no poster.** Instagram's public thumbnails aren't fetchable, so an Instagram `video` with no `poster=` word falls back to a plain placeholder tile. Author a `poster` for a real still.

## Authoring

```markdown
<!-- @meta{layout=video, class=companion} -->

## Watch the 90-second product tour.

One screen, one story — the fastest way to see the product work.

`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ", title="A guided walkthrough"}`
```

## Variants (component-specific)

### `companion` — companion

The player beside the claim it proves.

```markdown
<!-- @meta{layout=video, class=companion} -->

## companion seats the player beside its pitch.

Ninety seconds, unscripted: signup to a published deck without touching support.

`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ", title="Ree A., Head of Ops at Northwind", poster="sample:video-poster.svg"}`
```

### `gallery` — gallery

A contained, matted exhibit.

```markdown
<!-- @meta{layout=video, class=gallery} -->

## gallery mats the player like an exhibit.

`@video{"https://vimeo.com/1084537", title="The reference onboarding walkthrough, contained on its matte.", poster="sample:video-poster.svg"}`
```

### `qr` — qr

Adds a scannable code; combines with any look.

```markdown
<!-- @meta{layout=video, class=companion qr} -->

## qr hands the video to the room’s phones.

The full 90-second tour — scan to open it on your phone.

`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ", title="Scan to watch", poster="sample:video-poster.svg"}`
```

## Media inside

The `video` slide seats one clip beside its heading (`companion`), under it (the default) or on a matte (`gallery`), and on a `qr` slide adds a code of the watch address beside it. The clip keeps its own size, frame, finish and tone. A `@video{…}` record sits in the layout's flow and sizes itself.

| Setting | Here |
|---|---|
| size (`sm` `md` `lg`) | the record's word, inside the box the layout gives it |
| frame | the record's word |
| finish | the record's word |
| tone | the record's word |
| `show=` (the words on the slide) | `show=title` unless the record says otherwise |

The words themselves (the address, `title`, `description`) are always the author's: a layout may hide or restyle them, never change them. Hidden words still reach a screen reader, the tooltip, the print notes and narration. Design: `engineering/decisions/2026-10-16-media-plugins.md` §4.7.

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

On this layout, modifiers that style the **heading** and **table** have no effect: measured by `npm run check:modifier-effects` (`lib/core/modifier-effects.generated.json`).

## Related components

- [`image`](./image.md) — the visual is a still photo or screenshot, not a video
- [`closing`](./closing.md) — the send-off is a call to action with a QR, not a specific clip
- [`diagram`](./diagram.md) — the motion you want is an animated process — a Mermaid diagram may say it statically

## Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/imagery/video>
