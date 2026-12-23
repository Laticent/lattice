---
marp: true
palette: indaco
pagination: true
header: "Lattice · Reinsurance tower"
meta: "Tower"
---

<!-- @meta{layout=title, class=silent} -->

`Charts · tower`

# A reinsurance program, layer by layer

Write each layer as its limit in excess of its attachment, then list the reinsurers and their shares under it. The chart sorts the layers, keeps one color per reinsurer and shows what is still open.

---

<!-- @meta{layout=tower} -->

`Property catastrophe program · 2027`

## Six reinsurers carry $310M above a $50M retention.

- Layer 3 `$200M xs $160M`
  - Acme Re `30%`
  - Globex Re `25%`
  - Helios Re `20%`
- Layer 2 `$70M xs $90M`
  - Acme Re `40%`
  - Vantage Re `35%`
  - Umbra Re `25%`
- Layer 1 `$40M xs $50M`
  - Globex Re `60%`
  - Meridian Re `40%`
- Retention `$50M`

---

<!-- @meta{layout=tower} -->

`Renewal status · November 12`

## The top layer is 75% placed, with six weeks to go.

- Retention `$50M`
- Layer 1 `$40M xs $50M`
  - Globex Re `60%`
  - Acme Re `40%`
- Layer 2 `$70M xs $90M`
  - Acme Re `40%`
  - Vantage Re `60%`
- Layer 3 `$200M xs $160M`
  - Acme Re `30%`
  - Globex Re `25%`
  - Helios Re `20%`

---

<!-- @meta{layout=tower} -->

`Casualty excess · EUR`

## A European client's tower, written in its own currency.

- Retention `EUR 25 Mio.`
- Layer 1 `EUR 25 Mio. xs EUR 25 Mio.`
  - Atlas Re `50%`
  - Orion Re `50%`
- Layer 2 `EUR 50 Mio. xs EUR 50 Mio.`
  - Atlas Re `40%`
  - Orion Re `35%`
  - Borealis Re `25%`
- Layer 3 `EUR 100 Mio. xs EUR 100 Mio.`
  - Borealis Re `60%`
  - Orion Re `40%`

---

<!-- @meta{layout=tower} -->

`Structure only`

## Before placement, a tower can show the layers alone.

- Retention `$25M`
- Layer 1 `$75M xs $25M`
- Layer 2 `$100M xs $100M`
- Layer 3 `$150M xs $200M`

---

<!-- @meta{layout=tower, class=dark} -->

`Property catastrophe program · 2027`

## Acme Re's line runs through every layer.

- Layer 3 `$200M xs $160M`
  - Acme Re `30%`
  - Globex Re `25%`
  - Helios Re `20%`
  - Vantage Re `25%`
- Layer 2 `$70M xs $90M`
  - Acme Re `40%`
  - Vantage Re `35%`
  - Umbra Re `25%`
- Layer 1 `$40M xs $50M`
  - Globex Re `60%`
  - Acme Re `40%`
- Retention `$50M`

---

<!-- @meta{layout=content} -->

## How to write a tower.

- One bullet per layer: its name, then its size as `$40M xs $50M` (limit, then attachment). `x/s` and `excess of` work too.
- A size with no `xs` is the retention, the part the client keeps.
- Under each layer, one bullet per reinsurer with its share, such as `Acme Re 30%`. What is left over shows as Open.
- Layers are drawn at the same height so small bottom layers stay readable. Their sizes are printed beside them.
