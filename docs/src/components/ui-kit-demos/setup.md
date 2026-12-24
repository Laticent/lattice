You need React 19 and Tailwind 4. The parts are files you copy, so you own them and can change anything.

## 1. Install the packages

This covers every part. For only a few parts, install `tw-animate-css` and what each part's page lists.

```bash
npm install radix-ui class-variance-authority clsx tailwind-merge lucide-react cmdk sonner react-resizable-panels tw-animate-css
```

## 2. Copy the files

[Get the files](https://github.com/Laticent/kits/tree/main/ui). Copy `components/`, `lib/` and `tokens.css` into your app's `src` folder. Point `@/` at that folder in your TypeScript and bundler settings, so `@/components/ui/button` finds the button.

## 3. Add the styles

`tokens.css` goes after Tailwind. The last rule paints the page itself.

```css
@import "tailwindcss";
@import "./tokens.css";

html, body {
  background: var(--bg);
  color: var(--text-body);
  font-family: var(--font-body);
}
```

Then set your colors: [Theme It](theme.html) shows how.

## 4. Mark your app's root

The class gives headings, lists and links inside it a clean start. It goes on the element your app renders into, in `index.html`.

```html
<div id="root" class="lx-ui"></div>
```

No `index.html` in your framework? Put `className="lx-ui"` on the element around your app.

## 5. Use a part

```tsx
import { Button } from "@/components/ui/button"

export function Save() {
  return <Button onClick={() => alert("Saved")}>Save report</Button>
}
```

That is all. [Try the parts](index.html), then copy the code from any of them.

## Working with an AI agent?

Give it `SKILL.md`, which comes with the files. It has the full rules for a whole app: which part to pick, how to combine them, motion, keyboard and phones. You can [read the full guide here](guide.html) too.
