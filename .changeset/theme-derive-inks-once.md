---
"@laticent/lattice": patch
---

Deriving a theme with an analogous or single-brand-color chart ramp is about five times faster again: `deriveTheme`, which the Foundry runs on every color change, takes about 150 ms instead of 700 to 900 ms (measured in Node), with exactly the same colors. The diverging chart ramp now picks its lift from the colors alone and solves each step's text color once.
