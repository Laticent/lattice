studio: +295

A press on any button of the loading screen is kept, and the app presses its own button of that name (#4834). The app's half is in
the startup code because it runs as the app takes over: one function that finds and presses the button, one that lights it while the press waits for the deck, and one more condition
that keeps the first-visit card back while a menu or sheet is open. The loading screen's half is in the page itself.
