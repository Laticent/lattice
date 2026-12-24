Most parts use these five sizes, so a page built from them already reads in order. Use the same five for the text you add. A few small parts, such as keyboard keys, set their own size.

## Pick a size by its job

{{ladder}}

Set your typeface once, as `--font-body`. Every part follows. [Theme It](theme.html) shows where.

## Give names capitals

Ask one question of every label: does it **name** something, or does it **say** something?

A button, a menu item, a tab or a window has a name. Give it title case: capitalize every word except small ones in the middle, such as *a*, *the*, *and*, *to* and *in*.

A question, a hint or a message says something. Give it sentence case: capitalize the first word and names, nothing else.

| Part | Write | Not |
|---|---|---|
| Button | Save Changes | Save changes |
| Menu item | Export to PDF | Export To PDF |
| Field label | Project Name | Project name |
| Checkbox, switch | Show line numbers | Show Line Numbers |
| Dialog that asks | Delete this project? | Delete This Project? |
| Message | Changes saved | Changes Saved |

Then people can tell what to choose from what explains it, and a name holds together inside a sentence: "Choose Move Up to move it one place."

This is one convention, not a law. If your app already has its own, keep it, and use it everywhere. It is also for English only: German, for example, capitalizes every noun.

## Keep all capitals for small labels

A tiny label above a group can be all capitals. Use three words at most. Write the words normally and add the `uppercase` class: a screen reader could spell out typed capitals letter by letter.

```tsx
<span className="text-xs font-semibold uppercase text-muted-foreground">
  Recent Files
</span>
```

## Keep it easy to read

- Use one size for reading. Make a word stand out with weight or color, not with a new size.
- Keep a line of text under about 75 characters. `max-w-prose` does it.
- Two pieces of text that do different jobs should differ in two ways, such as size and color.
- Do not shrink text to make it fit. Cut words instead.
