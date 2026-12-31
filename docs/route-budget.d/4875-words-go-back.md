studio: +16

The slide panel now gets the list of layouts a slide can start from (#4875), so words typed for a deleted slide go back on it by themselves only when somebody had written on that slide. The 16 bytes are that one property in the Studio's startup file; the rule itself is in the panel's own chunk, which loads later.
