Most parts use these five sizes, so a page built from them already reads in order. Use the same five for the text you add. A few small parts, such as keyboard keys, set their own size.

## Pick a size by its job

{{ladder}}

Set your typeface once, as `--font-body`. Every part follows. [Theme it](theme.html) shows where.

## Use sentence case

Capitalize the first word and names. Nothing else. This goes for titles, buttons, menus, tabs and labels.

| Write | Not | Why |
|---|---|---|
| Save changes | Save Changes | Only the first word takes a capital. |
| Open in GitHub | Open in Github | A name keeps its owner's spelling. |
| Export as PDF | Export as Pdf | An acronym stays in capitals. |
| Delete project? | DELETE PROJECT? | All capitals are slower to read. |

Then a capital always means a name, and nobody has to decide between "Save As" and "Save as".

## Keep all capitals for small labels

A tiny label above a group can be all capitals. Use three words at most. Write the words normally and add the `uppercase` class: a screen reader could spell out typed capitals letter by letter.

```tsx
<span className="text-xs font-semibold uppercase text-muted-foreground">
  Recent files
</span>
```

## Keep it easy to read

- Use one size for reading. Make a word stand out with weight or color, not with a new size.
- Keep a line of text under about 75 characters. `max-w-prose` does it.
- Two pieces of text that do different jobs should differ in two ways, such as size and color.
- Do not shrink text to make it fit. Cut words instead.
