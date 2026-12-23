studio: +300
playground: +287
home: +287
components: +287
getting-started: +287
The dropdown menu now keeps a click made while it fades out (`withClaimedFocus`), and a panel opened from a menu item returns focus to the menu button (`returnTarget`): the user's keystroke stays where they clicked.
Every route that loads the kit's menus carries the same helper, about 280 B: it also keeps where the press landed, for a tap on iOS whose target is the menu's tap-away layer. Given back first: the helper reads the last press once, with no reset hook or connection check, and only the dropdown menu uses it: a Select, a Popover and a Dialog already block the page or record the click themselves.
