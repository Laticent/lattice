---
"@laticent/lattice": patch
---

Function plots no longer pull in a `math-codegen` with a remote-code-execution hole. `function-plot`'s expression compilers now resolve to `math-codegen` 0.4.4 (`built-in-math-eval` 0.3.3, `interval-arithmetic-eval` 0.5.4). Plots render the same.
