studio: +8192
playground: +300
home: +100
Lente-build PR 3 (#4071), measured locally against origin/main with docs/scripts/measure-route-base.sh: studio
eagerJsGz +8139 B, playground +161 B, home +17 B. S6 puts the title row in Compose and the title field with Done in the
source editor, and the Studio's eager graph carries Lente's outline and section reader (lib/core/lente-host.mjs) and the
shared title reader (lib/core/slide-title.mjs). Given back first: the Squadra bridge takes the kernel's front-matter
reader through its deps instead of importing it, which restored main's chunking and took back about 1 KB of engine
chunk overhead; and the title writer (applyTitle, setTitleField) left the lint core for docs/src/components/studio/slide-title-edit.mjs,
which the Studio loads on Done, taking 757 B gz off studio lintCoreGz. Every route stays under its ceiling, so no
ceiling moves (the plan on #4063 approved studio +8192 B).
