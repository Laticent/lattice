Every part takes its colors from the names below. Set them once for light and once for dark, and every part follows. Try it now: pick a theme at the top of this page.

## Set your colors

This is a full theme, in light and dark. Change the values to yours.

{{theme}}

## What each one colors

{{roles}}

For sizes and capital letters, see [Set the Type](type.html).

## Turn on dark mode

Dark mode is one attribute on the page: `data-mode="dark"`. This script goes in the page's `head`. It uses the reader's saved choice, or follows their system, and it runs before the page shows, so nothing flashes.

```html
<script>
  let mode
  try { mode = localStorage.getItem("mode") } catch {}
  mode ||= matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
  document.documentElement.dataset.mode = mode
</script>
```

Your switch calls this, with `"dark"` or `"light"`. It changes the page and saves the choice.

```js
function setMode(mode) {
  document.documentElement.dataset.mode = mode
  try { localStorage.setItem("mode", mode) } catch {}
}
```

## Check that people can read it

- Text needs a contrast of 4.5 to 1 on `--bg` and on `--bg-alt`.
- `--on-accent` needs 4.5 to 1 on `--accent`.
- Check light and dark. A color that works in one often fails in the other.

The themes in the menu already pass these checks. Four of them are made for color blindness.
