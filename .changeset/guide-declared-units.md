---
"@laticent/lattice": patch
---

The Guide now encloses a KPI stat, an agenda stop and a divider's eyebrow as one unit, because the component says what a unit is instead of the Guide guessing from distances.

The kpi, agenda and divider manifests declare their units in a new `guideUnits` field: a kpi's number, label and plan line are one `stat`; an agenda line's title and page are one `item`; a divider's "Part 01" is one `eyebrow`. A ring, box or pill on anything inside a unit encloses all of its words, however far apart they sit, where before it took in only words within 14 slide pixels. A bullet's or number's marker still marks just itself. A census test fails any declared unit or part that the component's own samples stop rendering. Narrated HTML exports and Present in the Studio both get the change. The slide's own markup is unchanged; the Guide script inside a narrated export changes.
