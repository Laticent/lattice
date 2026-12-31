# NOT READY: a saved copy of work on #4693

This branch keeps work safe while it is unfinished. Do not review or merge it. PR #4693 stays as it is at be3981bbe.

What it changes: an edit is saved as the letters that changed, not as whole lines (`docs/src/lib/vault/text-steps.ts`,
`deck-doc.ts`, `docs/src/components/studio/typed-early.ts`, `typed-records.ts`, `deck-vault.ts`).

The files here are the random tests and scripts, with `.txt` added. They name paths of the machine they ran on.

- `letters.test.ts.txt`: random typing in one to three tabs. Each letter must be there once at the end.
- `saved.test.ts.txt`: decks saved by an older version, opened by this one and by the older one again.
- `slow.sh.txt`, `typing.spec.ts.txt`: typing speed beside main on a CPU slowed four times.

State on 2026-12-31: all Studio and vault tests pass, and speed is level with main. The random test found two lost texts in
20,000 runs (kind `made`, seeds 60942 and 63429). Their cause is fixed here (`cutsId`), and the same 20,000 seeds run again.
