# Feybon brand kit

Everything you need to use the Feybon name and symbol: files, colors and the rules for them.
You can work from this page alone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="svg/feybon-lockup-on-dark.svg">
  <img alt="The Feybon symbol and name" src="svg/feybon-lockup-on-light.svg" width="323">
</picture>

## Pick a file

Start from the ground the logo will sit on, then pick the size.

| You need | On a light ground | On a dark ground | On gray, color or a photo |
| --- | --- | --- | --- |
| The logo: symbol plus name | `svg/feybon-lockup-on-light.svg` | `svg/feybon-lockup-on-dark.svg` | a tile, with no name, or this logo on a plain cream or night panel |
| The logo, under 122 px wide | `svg/feybon-lockup-min-on-light.svg` | `svg/feybon-lockup-min-on-dark.svg` | the same |
| The symbol | `svg/feybon-mark-on-light.svg` | `svg/feybon-mark-on-dark.svg` | a tile, cream or night: see [Backgrounds](#backgrounds) |
| The symbol, under 30 px | `svg/feybon-mark-min-on-light.svg` | `svg/feybon-mark-min-on-dark.svg` | a small tile, cream or night |
| The name alone | `svg/feybon-wordmark-on-light.svg` | `svg/feybon-wordmark-on-dark.svg` | not used |
| One ink | the `-black` files in `svg/single-color/` | the `-white` files in `svg/single-color/` | whichever of the two contrasts |

A program that can't read SVG gets the same drawing from `png/`. Take the `@2x` or `@3x` file for a
sharp screen.

**A place with light and dark modes needs both files.** Every drawing that depends on its ground comes as a
pair. Show the light file in light mode and the dark file in dark mode, as the logo at the top of this page
does.

**Two files change by themselves.** `svg/feybon-mark.svg` and `svg/feybon-mark-min.svg` switch to
their dark colors when the viewer's system is dark. They can't know what page they are on, so use them
only where you can't choose, such as a browser tab. When you know the ground, use an `-on-light` or
`-on-dark` file.

## The symbol

The symbol is called Spectrum Cell. It is a small grid, joined by straight lines, with a colored dot at
every crossing and one gold dot in the middle.

It pictures what Feybon does. You bring the points: one idea to a dot. Feybon supplies the structure that
joins them into one deck. The gold dot in the middle is the one thing the room should remember, and
everything else is arranged around it.

One rule runs through the drawing and the product: **structure is ink, color is signal.** The lines are
always one ink color. Only the dots carry the spectrum. In the full symbol it runs left to right, from
blue to olive.

There are two drawings. The full symbol has nine dots. The small symbol has five and thicker lines, for
sizes where nine would blur. Its outer dots go clockwise from the top: blue, plum, amber, violet.

## Symbol and name together

The middle of the symbol sits on the middle of the capital F, not on the tail of the y. So the symbol
reaches as far above the F as below the line the letters stand on. Two outer dots of space part it from the
name.

There are two sizes of logo, and each has its own proportion:

- **The logo:** the full symbol, 62 units tall where the capital F is 49.
- **The small logo:** the small symbol, 70 units tall where the capital F is 49. This symbol has fewer dots
  and is used small, where its lines get thin, so it stands a little larger beside the name.

Always use the files. Don't put the symbol and the name together yourself.

## Clear space

Keep one outer dot clear on every side, measured from the drawing. Nothing else enters that band: no
text, no edge, no other logo.

![Clear space around each drawing](figures/clear-space.png)

<!-- table: clear-space -->
| Drawing | Clear space, as a share of the file's height | Already inside the file | Add around the file |
| --- | --- | --- | --- |
| Symbol | 12.5% | 16.1% | nothing |
| Small symbol | 17.2% | 4.9% | 12.2% |
| Symbol plus name | 12% | 12% | nothing |
| Small symbol plus name | 13% | 13% | nothing |
| Name | 16.7% | 0% | 16.7% |
<!-- /table -->

## Smallest sizes

![Each drawing at its smallest size, enlarged](figures/minimum-size.png)

<!-- table: smallest -->
| Drawing | Smallest width on screen |
| --- | --- |
| Symbol | 30 px |
| Small symbol | 16 px |
| Tile | 29 px |
| Small tile | 20 px |
| Name | 70 px |
| Symbol plus name | 122 px |
| Small symbol plus name | 104 px |
<!-- /table -->

These are measured on a 1x screen (`source/minsize.js`). At each size, every outer line of the symbol
still reaches 3:1 against its ground, and the six letters of the name stay whole and apart. Under 30 px,
switch to the small symbol. The small tile draws the symbol smaller than the file, so it needs more
room than the small symbol. Under 122 px wide, switch from the logo to the small logo. Print has not been tested: ask your printer for a proof of
any small use.

## Backgrounds

![The symbol and the tiles on ten grounds](figures/backgrounds.png)

- **White, cream and very light tints:** the `-on-light` files.
- **Near-black and the brand navy:** the `-on-dark` files.
- **Gray, strong color, photos and video:** a tile. The dots are middle tones, so a middle-tone ground
  swallows them. On mid gray neither plain symbol works.
- **A round avatar:** use `png/avatar/`. The ground fills the whole square, so any crop is safe.

In the picture, a red frame means no. The plain symbol works where its lines reach 3:1 against the
ground and every dot reaches 2:1. A tile always works, but its own edge needs 1.5:1 to show. The night
tile's edge disappears on near-black, such as GitHub's dark page, and the cream tile's on white and cream.
The symbol still reads there.

**Which tile?** The kit has a cream one and a night one, and neither is the main one. On grounds lighter than
mid gray, use the night tile. On darker ones, use the cream tile. On mid gray itself either works. Then the
tile's edge shows clearly.
A place that follows light and dark mode uses both: night in light mode, cream in dark mode.

The numbers are contrast ratios. 3:1 is the least a graphic needs (WCAG 1.4.11), and bold means it gets
there.

<!-- table: grounds -->
| Ground | Navy lines | Sky lines | Weakest dot | Cream tile's edge | Night tile's edge |
| --- | --- | --- | --- | --- | --- |
| white `#FFFFFF` | **11.29** | 2.64 | 2.45 (`#C8A040`) | 1.07 | **18.79** |
| cream `#FAF7F2` | **10.57** | 2.47 | 2.30 (`#C8A040`) | 1.00 | **17.58** |
| light gray `#E5E5E5` | **8.97** | 2.10 | 1.95 (`#C8A040`) | 1.18 | **14.91** |
| gray 25% `#BFBFBF` | **6.14** | 1.44 | 1.33 (`#C8A040`) | 1.72 | **10.22** |
| mid gray `#808080` | 2.86 | 1.49 | 1.04 (`#5B86B8`) | **3.70** | **4.76** |
| gray 65% `#595959` | 1.61 | 2.65 | 1.59 (`#A8628A`) | **6.55** | 2.68 |
| brand navy `#003D66` | 1.00 | **4.27** | 2.57 (`#A8628A`) | **10.57** | 1.66 |
| GitHub dark `#0D1117` | 1.68 | **7.16** | **4.31** (`#A8628A`) | **17.71** | 1.01 |
| night `#15110D` | 1.66 | **7.11** | **4.28** (`#A8628A`) | **17.58** | 1.00 |
| black `#000000` | 1.86 | **7.95** | **4.78** (`#A8628A`) | **19.65** | 1.12 |
<!-- /table -->

On the night tile every line and every dot passes. On cream the gold, amber and olive dots do not, on
the tile or on a page. The navy lines and the other dots still carry the shape there.

## Colors

![Every brand color with its values](figures/palette.png)

<!-- table: colors -->
| Color | Hex | OKLCH | Role | On cream | On night |
| --- | --- | --- | --- | --- | --- |
| navy | `#003D66` | `oklch(34.9% 0.090 246.2)` | lines on a light ground | **10.57** | 1.66 |
| sky | `#4FA8DA` | `oklch(69.8% 0.112 236.1)` | lines on a dark ground | 2.47 | **7.11** |
| gold | `#C8A040` | `oklch(72.5% 0.122 86.0)` | the core | 2.30 | **7.66** |
| gold-deep | `#7A5A10` | `oklch(48.8% 0.094 82.6)` | the core's inner ring | **5.96** | 2.95 |
| ink | `#1E1A15` | `oklch(22.1% 0.011 73.3)` | the name on a light ground | **16.19** | 1.09 |
| cream | `#FAF7F2` | `oklch(97.7% 0.007 80.7)` | the light ground, and the name on a dark ground | 1.00 | **17.58** |
| night | `#15110D` | `oklch(18.1% 0.010 67.1)` | the dark ground | **17.58** | 1.00 |
| blue | `#5B86B8` | `oklch(61.0% 0.090 252.9)` | dot 1 of the spectrum | **3.54** | **4.96** |
| violet | `#7B72C0` | `oklch(59.4% 0.117 287.6)` | dot 2 of the spectrum | **3.92** | **4.48** |
| plum | `#A8628A` | `oklch(58.7% 0.104 345.5)` | dot 3 of the spectrum | **4.11** | **4.28** |
| red | `#C45D5D` | `oklch(60.4% 0.132 21.8)` | dot 4 of the spectrum | **3.88** | **4.54** |
| amber | `#D08C42` | `oklch(69.5% 0.122 65.5)` | dot 5 of the spectrum | 2.62 | **6.72** |
| olive | `#B8A032` | `oklch(70.7% 0.128 96.5)` | dot 6 of the spectrum | 2.42 | **7.26** |
<!-- /table -->

The full symbol has five columns of dots, so its three middle columns take colors between these six. For code, use `tokens/tokens.css` or `tokens/tokens.json`.

### Print

<!-- table: print -->
| Color | C | M | Y | K | Total ink |
| --- | --- | --- | --- | --- | --- |
| navy | 100 | 79 | 36 | 24 | 239% |
| sky | 64 | 19 | 2 | 0 | 85% |
| gold | 22 | 36 | 90 | 1 | 149% |
| gold-deep | 42 | 56 | 100 | 29 | 227% |
| ink | 66 | 66 | 71 | 79 | 282% |
| cream | 1 | 2 | 4 | 0 | 7% |
| night | 68 | 67 | 69 | 82 | 286% |
| blue | 67 | 42 | 9 | 0 | 118% |
| violet | 56 | 60 | 0 | 0 | 116% |
| plum | 36 | 72 | 24 | 1 | 133% |
| red | 18 | 76 | 60 | 4 | 158% |
| amber | 16 | 49 | 87 | 2 | 154% |
| olive | 29 | 31 | 99 | 2 | 161% |
<!-- /table -->

These come from a generic coated-paper profile (`source/print.py`). Give the printer the hex values too,
and let them convert with the profile for their own press and paper. There is no Pantone number here: a
real one needs a printed guide held next to a proof, and nobody has done that yet.

## Single color

For one-ink printing, engraving, embroidery and stamps, use `svg/single-color/`. The core loses its inner
ring, and the thin gap around each dot stays open. The `-currentcolor` files take the color of the text around them when you paste them
into a page. Never turn the color files gray instead: the dots end up almost the same shade.

## Don't

![Eight ways not to use the logo](figures/misuse.png)

Don't redraw the symbol, set the name in another font, or put either inside a sentence. In text, write
Feybon with a capital F.

## Voice, type and color themes

These have their own guides:

- **Words on a slide:** [design/editorial.md](../editorial.md). **Words about the product:** [engineering/house-style.md](../../engineering/house-style.md).
- **Type:** [design/typography.md](../typography.md). The name is drawn from Fraunces 600, and is an outline so it looks the same everywhere.
- **Color themes for decks:** [design/theming.md](../theming.md). A deck's palette never recolors the logo.

**Permission:** [TRADEMARKS.md](../../TRADEMARKS.md) says who may use the name and the logos, and for what.

## Every file

Vector files, in `svg/`:

| File | What it is |
| --- | --- |
| `svg/feybon-mark.svg` | Symbol; follows the viewer's system |
| `svg/feybon-mark-on-light.svg`, `svg/feybon-mark-on-dark.svg` | Symbol, fixed |
| `svg/feybon-mark-min.svg` | Small symbol; follows the viewer's system |
| `svg/feybon-mark-min-on-light.svg`, `svg/feybon-mark-min-on-dark.svg` | Small symbol, fixed |
| `svg/feybon-lockup-on-light.svg`, `svg/feybon-lockup-on-dark.svg` | Symbol plus name |
| `svg/feybon-lockup-min-on-light.svg`, `svg/feybon-lockup-min-on-dark.svg` | Small symbol plus name |
| `svg/feybon-wordmark-on-light.svg`, `svg/feybon-wordmark-on-dark.svg` | The name alone |
| `svg/feybon-tile-cream.svg`, `svg/feybon-tile-night.svg` | Symbol on its own ground |
| `svg/feybon-tile-min-cream.svg`, `svg/feybon-tile-min-night.svg` | Small symbol on its own ground |
| `svg/single-color/feybon-mark-black.svg`, `svg/single-color/feybon-mark-white.svg`, `svg/single-color/feybon-mark-currentcolor.svg` | Symbol, one color |
| `svg/single-color/feybon-mark-min-black.svg`, `svg/single-color/feybon-mark-min-white.svg`, `svg/single-color/feybon-mark-min-currentcolor.svg` | Small symbol, one color |
| `svg/single-color/feybon-lockup-black.svg`, `svg/single-color/feybon-lockup-white.svg`, `svg/single-color/feybon-lockup-currentcolor.svg` | Symbol plus name, one color |
| `svg/single-color/feybon-lockup-min-black.svg`, `svg/single-color/feybon-lockup-min-white.svg`, `svg/single-color/feybon-lockup-min-currentcolor.svg` | Small symbol plus name, one color |
| `svg/single-color/feybon-wordmark-black.svg`, `svg/single-color/feybon-wordmark-white.svg`, `svg/single-color/feybon-wordmark-currentcolor.svg` | The name, one color |

Pictures, in `png/`. The symbol and logo pictures have a clear background. The app icons, avatars,
share cards, tiles and `favicon.ico` bring their own. The single-size favicons are clear with navy lines,
so they fade on a dark tab bar: use `favicon.ico` where you can.

| File | What it is |
| --- | --- |
| `png/favicon/favicon.ico` | Browser tab, 16, 32 and 48 px in one file, on cream |
| `png/favicon/favicon-16.png`, `png/favicon/favicon-32.png`, `png/favicon/favicon-48.png` | Browser tab, one size each |
| `png/app/apple-touch-icon-180.png` | iPhone and iPad home screen |
| `png/app/icon-192.png`, `png/app/icon-512.png` | Android and desktop app icon |
| `png/app/icon-512-maskable.png` | Android icon that the phone crops to its own shape |
| `png/avatar/avatar-cream-400.png`, `png/avatar/avatar-cream-1000.png` | Profile picture, cream |
| `png/avatar/avatar-night-400.png`, `png/avatar/avatar-night-1000.png` | Profile picture, near-black |
| `png/symbol/feybon-mark-on-light@{1,2,3}x.png`, `png/symbol/feybon-mark-on-dark@{1,2,3}x.png` | Symbol, 128 px |
| `png/symbol/feybon-mark-min-on-light@{1,2,3}x.png`, `png/symbol/feybon-mark-min-on-dark@{1,2,3}x.png` | Small symbol, 32 px |
| `png/symbol/feybon-tile-cream@{1,2,3}x.png`, `png/symbol/feybon-tile-night@{1,2,3}x.png` | Tile, 128 px |
| `png/logo/feybon-lockup-on-light@{1,2,3}x.png`, `png/logo/feybon-lockup-on-dark@{1,2,3}x.png` | Symbol plus name, 360 px wide |
| `png/logo/feybon-lockup-min-on-light@{1,2,3}x.png`, `png/logo/feybon-lockup-min-on-dark@{1,2,3}x.png` | Small symbol plus name, 120 px wide |
| `png/logo/feybon-wordmark-on-light@{1,2,3}x.png`, `png/logo/feybon-wordmark-on-dark@{1,2,3}x.png` | The name, 240 px wide |
| `png/share/share-light-1200x630.png`, `png/share/share-dark-1200x630.png` | Link preview card |

Colors for code: `tokens/tokens.css` and `tokens/tokens.json`.

All vector files on one page: [light sheet](figures/contact-sheet-light.png), [dark sheet](figures/contact-sheet-dark.png).

## Change the kit

Don't edit a file by hand. The shape is in `source/draw.py`, the colors in `source/color.py`. Change one,
then run these from the repository root:

```sh
python3 design/logo/generate.py            # svg/, tokens/, the tables on this page, the site's copies
node design/logo/source/minsize.js         # smallest sizes; then run generate.py again
node tools/make-pwa-icons.js               # app icons and favicon.ico
node design/logo/source/pictures.js        # png/
node design/logo/source/figures.js         # figures/
node design/logo/source/contact-sheet.js   # the two sheets
node tools/make-og-card.js                 # the site's own link preview; needs npm run build first
```

A new browser version can shift a PNG's colors by a level or two. If you did not change the drawing, don't
commit new PNGs.

`source/outline-wordmark.py`, `source/name-font.py` and `source/print.py` need extra downloads; each says how at its top.

On Feybon's own site, use `BrandLockup` from `docs/src/components/site/BrandLockup.tsx`. Give it the
height of the capital F and it works out the rest, from numbers `generate.py` writes. It follows the site's light or dark setting. `BrandName` draws the
name alone. On paper it is text in a font that
holds only the logo's outline. `source/name-font.py` writes that font from `source/wordmark.json`.

Two files hold copies of the small symbol: `docs/src/components/site/BrandMark.tsx`
and `docs/src/components/studio/FeybonMark.tsx`. Update them by hand; a test fails if the dots, the lines or their colors differ.
`lib/base/_logo/feybon-mark-min.svg` is the logo in rendered decks: changing it changes every deck that uses it.
