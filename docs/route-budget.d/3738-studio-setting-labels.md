studio: +1810

D3 names every Studio settings row after its front-matter key (Card Lift, Pagination), so the Studio
now carries each key's display name on first paint: the generated label table
(`docs/src/lib/setting-labels.generated.ts`, +1,154 B in the venue chunk), the grouped rows and
spoken names for keys with parts (+505 B in StudioIsland), and the name-to-key map Live follow uses
(+151 B). Given back first: the rows had imported the whole settings table for these names
(+3,469 B); the generated table carries the names and nothing else, which cut the PR's growth from
4,205 B to 1,810 B.
