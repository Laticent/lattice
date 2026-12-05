---
marp: true
theme: indaco
pagination: true
header: "Lattice · map"
---

<!-- @meta{layout=title, class=silent} -->

# map

`Evidence · Spatial · Series`

A world-countries (or US-states) basemap that fills regions by value (choropleth) or category (highlight) so the audience leaves knowing where.

---

<!-- @meta{layout=map, footer=Default · map} -->

## The map fills regions by value.

- India `48.2`
  - Largest by volume, thinnest by margin
  - Two new state hubs this year
- Nigeria `36.4`
- Kenya `31.0`
- Brazil `27.5`
- Indonesia `19.3`
- Ethiopia `14.1`
- Bangladesh `11.8`
- Peru `9.6`


---

<!-- @meta{layout=map, class=us, footer="us · map us — The US-states basemap, with insets."} -->

## us swaps in the US-states basemap.

- California `48.2`
- Texas `36.4`
- New York `31.0`
- Florida `27.5`
- Illinois `19.3`
- Ohio `14.1`
- Georgia `11.8`
- Washington `9.6`


---

<!-- @meta{layout=map, class=world, footer="world · map world — The Basemap axis default, spelled out."} -->

## The same engine, pinned to the world basemap.

- Germany `42.7`
- Japan `35.1`
- Canada `28.9`
- Australia `21.4`
- Chile `16.2`
- Morocco `12.8`
- Vietnam `10.5`
- Iceland `7.3`


---

<!-- @meta{layout=map, class=highlight, footer="highlight · map highlight — Category fills instead of values."} -->

## highlight fills by category, not value.

- Kenya `East Africa`
- Nigeria `West Africa`
- India `South Asia`
- Brazil `Latin America`


---

<!-- @meta{layout=map, class=us diverging, footer="diverging · map diverging — Signed values around zero on the theme's diverging ramp: below zero one hue, above it the other, near zero the neutral middle."} -->

## diverging colors each state by which way it moved.

- California `+6.2`
- Texas `+4.1`
- Florida `+2.7`
- New York `-0.3`
- Illinois `-2.4`
- Ohio `-4.8`
- Michigan `-5.6`


---

<!-- @meta{layout=map, class=robinson, footer="robinson · map robinson — The Robinson projection swap."} -->

## robinson swaps the projection.

- United States `42`
- Brazil `31`
- Nigeria `27`
- Kenya `24`
- India `38`
- Indonesia `19`
- Germany `22`
- Australia `12`


---

<!-- @meta{layout=map, class=highlight grouped, footer="grouped · map grouped — Whole blocs fill as one."} -->

## grouped fills whole blocs at once.

- European Union `Tier 1`
- ASEAN `Tier 1`
- Sub-Saharan Africa `Tier 2`
- Latin America `Tier 2`


---

<!-- @meta{layout=map, class=us, footer="Stress test · map — A wide-range choropleth — the ceiling."} -->
<!-- @meta{stress-slide} -->

## A wide spread across fifteen states.

- California `512`
- Texas `438`
- New York `390`
- Florida `301`
- Pennsylvania `188`
- Illinois `164`
- Ohio `142`
- Georgia `121`
- North Carolina `98`
- Michigan `76`
- Arizona `54`
- Tennessee `41`
- Colorado `33`
- Oregon `22`
- Maine `9`


---

<!-- @meta{layout=map, class=dark, footer=Composition: dark · map dark} -->

## The map fills regions by value.

- India `48.2`
  - Largest by volume, thinnest by margin
  - Two new state hubs this year
- Nigeria `36.4`
- Kenya `31.0`
- Brazil `27.5`
- Indonesia `19.3`
- Ethiopia `14.1`
- Bangladesh `11.8`
- Peru `9.6`


---

<!-- @meta{layout=map, class=compact, footer=Composition: compact · map compact} -->

## The map fills regions by value.

- India `48.2`
  - Largest by volume, thinnest by margin
  - Two new state hubs this year
- Nigeria `36.4`
- Kenya `31.0`
- Brazil `27.5`
- Indonesia `19.3`
- Ethiopia `14.1`
- Bangladesh `11.8`
- Peru `9.6`


---

<!-- @meta{layout=map, class=accent, footer=Composition: accent · map accent} -->

## The map fills regions by value.

- India `48.2`
  - Largest by volume, thinnest by margin
  - Two new state hubs this year
- Nigeria `36.4`
- Kenya `31.0`
- Brazil `27.5`
- Indonesia `19.3`
- Ethiopia `14.1`
- Bangladesh `11.8`
- Peru `9.6`


---

<!-- @meta{layout=cards-grid, class=three claim-hero, footer=Anti-patterns · map} -->

## When NOT to reach for map.

- A map as decoration
  - If the regions aren't the comparison — you just want a US-shaped graphic behind some numbers — drop the basemap. An `image` scrim or a `stats` row carries headline figures without implying the geography is the message.
- Too many shades to read
  - A choropleth past a dozen distinct values asks the eye to rank colors it can't separate. Bucket the values, switch to `highlight` for a categorical read, or lead with a `progress` ranking and keep the map as support.
- Sub-region precision the basemap doesn't have
  - The basemaps draw US states and world countries — not counties, districts, sub-national regions, or city pins, and the world cut (110m) omits the smallest city-states. If the story lives below that line, a labeled `image` of the real map serves better than forcing it onto the basemap.

---

<!-- @meta{layout=closing, class=silent index} -->

## See also.

`Related components`

- `progress` — the regions are really a ranking — labeled bars compare magnitudes faster than shades
- `stats` — a few headline figures with no geography to place them on
- `piechart` — regional shares of a single whole rather than a value per place
- `image` — the geography needs detail (counties, cities, routes) the basemap can't draw
