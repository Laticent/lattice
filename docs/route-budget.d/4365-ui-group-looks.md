studio: +768
playground: +38
home: +37
components: +59
getting-started: +37
The radio and toggle groups gain their chip, segment and radio looks as cva variants (radio-group +414, toggle-group +240 gzip bytes), so 9 Studio call sites stop pasting the same class strings and the ui kit gets controls that draw something by default. The rest is the one z scale (tooltip, dialog and friends read --z-popup and --z-modal) and the control-layer token spellings in input and switch.
