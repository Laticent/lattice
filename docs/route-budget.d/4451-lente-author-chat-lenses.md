studio: +300
The Lente core the Studio loads at startup grows by the built-in `author` and `chat` lenses (#4451): their ids, the
registry keeping a reserved entry on write, and every unit as a member for the two (docs/src/lib/lente/types.ts,
registry.ts, approve.ts, doc.ts). It is spent from the Lente line's allowance of studio +16,000 bytes, which the owner
approved with the plan (https://github.com/Laticent/lattice/pull/4428#issuecomment-7909841873). CI measured +140
bytes; this declares a little more.
