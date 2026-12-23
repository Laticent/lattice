---
marp: true
palette: cuoio
pagination: true
header: "Lattice · Mermaid sankey bands"
---

<!-- @meta{layout=title, class=silent} -->

# Sankey flows read on a dark deck

`Diagram · Mermaid sankey bands`

Each band takes its source bar's pale color, like the fills on every other diagram, and labels paint above the bands. On a dark deck the flows used to sink into the canvas.

---

<!-- @meta{layout=diagram} -->

`01 · A budget split`

## Revenue funds the engine first, then the Studio.

```mermaid
sankey-beta
Revenue,Engine,40
Revenue,Studio,30
Revenue,Docs,10
Engine,Payroll,30
Engine,Cloud,10
Studio,Payroll,20
Studio,Cloud,10
```

---

<!-- @meta{layout=diagram} -->

`02 · A funnel`

## Where a thousand signals actually end up.

```mermaid
sankey-beta
Raw signals,Classified,1000
Classified,Scored,820
Classified,Discarded,180
Scored,Auto-decided,540
Scored,Escalated,280
Auto-decided,Decision log,540
Escalated,Decision log,280
```

---

<!-- @meta{layout=diagram} -->

`03 · Labels over crossing bands`

## Every label stays above the bands it sits on.

```mermaid
sankey-beta
Wages,Rent,550
Wages,Food,250
Wages,Savings,200
Bonus,Savings,300
Bonus,Travel,150
Savings,Index fund,400
Savings,Cash,100
```
