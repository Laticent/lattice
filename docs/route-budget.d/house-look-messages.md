studio: +854
playground: +794
home: +22

Messages that can't count on the site's style sheet now carry the house look themselves (#4928): the colors, fonts and
button in `house-look.js` (453 bytes, shared by the Stage window, the video overlay and the offline page), and drawn
icons and a card in the video overlay (316 bytes). They start with the page because each shows when something else has
failed to load. The home page's 22 bytes are
in two files it already loads (`LiveDemos`, `SlideExpand`), which now load beside the new piece.
