studio: +258

The DRY pass moves deck-shelf IO out of the studio store and into `deck-shelf-bridge` (+5,063 B gzip
against −4,965 B in `studio-store` and −604 B in `live-store`), so the net cost is small. After #4162
pushed the studio route past its soft line on `main`, those 258 bytes stopped being free. The owner
allowed +258 on #4158 instead of more trimming.
