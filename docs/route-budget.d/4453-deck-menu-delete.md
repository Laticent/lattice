studio: +230

The deck menu's rows (#4453): a touch screen gets a trash on every row with a row-tall hit area, a mouse gets the trash over
the slide count on hover without resizing the row, the keyboard gets Delete on the highlighted deck, and each row is named
by its title and slide count instead of the trash's label. The bytes are the Tailwind class strings for the touch and
no-touch cases, the Delete key handler and the `aria-labelledby` ids, all in `StudioShell`'s deck switcher, which renders
eagerly. CI's `check-route-budget` measured +181 on 3da4f12; the next commit added the trash's own button reset (`border-0 bg-transparent cursor-pointer`, since the menu is portaled outside `.lx-ui`'s button reset) and the dot's `shrink-0`, so this allows +230.
