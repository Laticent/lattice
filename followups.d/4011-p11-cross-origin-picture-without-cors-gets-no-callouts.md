---
origin: 4011
priority: P11
recorded: 2026-12-11
area: imagery
severity: low
swimlane: lib/transformers/picture-callouts.js
deferred: off-path — unconfirmed; read from the code by #4011's P4 checker, not reproduced
source: https://github.com/Laticent/lattice/pull/4011
---

# A picture from another site without CORS may get no callouts in the Studio, though the module says it does

why now   — `lib/transformers/picture-callouts.js` says a picture the page may not read "still gets its callouts: the size
            comes from the decoded image". But `readPicture` loads it with `crossOrigin = 'anonymous'`; a server that sends
            no CORS header then fails the load (`onerror`), `readPicture` resolves null, and the list stays unplaced. Since
            P4 the author grid reads its size the same way, so such a picture gets no grid either.
where     — `readPicture` in `lib/transformers/picture-callouts.js`.
done when — A picture from a host without CORS headers places its callouts (size from a plain load, light ink over a dark
            halo) in the Studio, or the comment says what really happens.
evidence  — The P4 checker's regrade on #4011 (2026-12-11), PLAUSIBLE.
verify    — A Studio e2e with a picture served cross-origin without `Access-Control-Allow-Origin`.
