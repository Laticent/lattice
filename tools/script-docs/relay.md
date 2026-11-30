---
group: Project queue
---
The relay board (engineering/workflow/relay.md §Relay): one markdown row per open PR that has a `<!-- relay-handoff -->` living comment, with branch, holder (read back to the merge base, or `?` when that cannot be read), baton state, last update, next step, claims and rescue refs waiting, across both people's accounts. `npm run relay -- sign` prints this session's signature line from LATTICE_ACTOR and `.github/actors.json`, or exits 1 with how to set it.
