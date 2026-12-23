studio: +222
playground: +220
home: +202
components: +204
getting-started: +197
The menu, select and popover now keep a click made while they fade out (`withClaimedFocus`), and a panel opened from a menu item returns focus to the menu button (`returnTarget`): the user's keystroke stays where they clicked.
Every route that loads the kit's menus carries the same helper, about 200 B. Given back first: the helper reads the last press once, with no reset hook or connection check, and dialogs keep Radix's default.
