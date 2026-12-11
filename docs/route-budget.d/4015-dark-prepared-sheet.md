studio: +6
Dark mode renders from the prebuilt preview sheet too (#4015): the renderer keeps one prepared renderer per mode and the sheet's check accepts the dark rule after the sheet, which costs 6 gzip bytes of startup JavaScript and saves a dark first visit 163 KB on the wire and about 60 ms of CSS composing per render of the default deck.
Given back first: the head seed loses its light-only test, and the mode now picks the theme name instead of a second code path.
