---
group: Meta
---
Check a saved `list_sessions` page against the fleet's tag scheme and plan gate (engineering/workflow/fleet.md §🛰️ Fleet board, "Tags", and §🗺️ Plan gate): prints one finding per line for a live session with no role tag, a desk lane not in engineering/fleet/desks.json, a tag that does not parse, two live command centers, two desks in one lane, a line with more than 2 sessions working at once, and a line of 2+ sessions or 3+ PRs with no `plan:` tag; exits 1 when it finds any. `/fleet` runs it on every board.
