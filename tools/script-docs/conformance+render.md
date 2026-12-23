---
group: Lint & audit
---
Render tier of the layout contract, report-only: every gallery slide (one per variant, all 75 layouts) rendered in pages, then overflow, axe, the card-row trigger and a contrast sweep over every shipped palette. Prints timing and findings by layout; `--only=a,b` limits it, `--json=file` saves the report. Held out of `npm test` and the per-PR tier until the owner sets the render budget.
