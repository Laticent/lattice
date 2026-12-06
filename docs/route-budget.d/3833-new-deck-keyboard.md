studio: +329
New deck on a phone raises the keyboard with the tap (#3887, the owner on a real iPhone: "keyboard shouldn't need a
tap"): keyboard-hold.ts focuses a stand-in text field inside the tap, and `newDeck` closes the deck menu first and keeps
its focus restore, so Compose's line takes the focus from the stand-in; the hold is taken only where that line can take
the focus, and released if it no longer can. All in StudioIsland. Nothing smaller does the
job: iOS raises the keyboard only for a focus inside the tap, and Compose's line exists only renders later.
