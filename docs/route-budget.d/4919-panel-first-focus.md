studio: +197
playground: +196
home: +196
components: +196
getting-started: +196
Typing right after a panel opens no longer presses Close. Every page loads the panel for its menu and Send feedback, so every page gets the two rules: where the focus starts (about 90 bytes), and where it goes back to when a loaded panel takes the place of its loading shell (about 150 bytes). Given back first: the hand-over code moved out of the persistent surface, so both use one copy (62 bytes).
