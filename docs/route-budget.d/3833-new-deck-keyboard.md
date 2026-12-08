studio: +329
New deck on a phone raises the keyboard with the tap, and typing lands (#3887, the owner on a real iPhone: "keyboard
shouldn't need a tap"): `newDeck` commits the new deck with flushSync and focuses Compose's line inside the tap, closing
the deck menu in the same commit and keeping its focus restore. All in StudioIsland. Nothing smaller does the job: iOS
starts typing only into a field focused inside the tap.
