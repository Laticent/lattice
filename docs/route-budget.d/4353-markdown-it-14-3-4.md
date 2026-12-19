studio: +503
playground: +503

markdown-it 14.3.4 (#4353): markdown-it's own new safety limits (a document-wide table cell budget and a reference
budget) grow its chunk +161 B, and the deck model's port of them, rule for rule, grows the slide-boundaries chunk
+298 B, and the helpers that keep its functions simple +44 B. Measured locally: studio and playground eagerJsGz +503 B each at f5774847 against main at 355d295d
(`measure-route-base.sh`, the script CI runs); every other route +0 eager.
