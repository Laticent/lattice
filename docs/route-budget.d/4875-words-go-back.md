studio: +29

The slide panel now gets the list of layouts a slide can start from (#4875), so words typed for a deleted slide go back on it by themselves only when somebody had written on that slide. It also gets the live session. These two properties are 32 bytes in the Studio's startup file (`StudioIsland`); the files around it are 3 bytes smaller together. The rule itself is in the panel's own chunk, which loads later.
