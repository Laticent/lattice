playground: +12
home: +12
components: +12
getting-started: +12

The ui kit's live demos (#4504) found the command palette's key hint at 3.8:1 on the highlighted row, under AA. One
Tailwind class in `ui/command.tsx` (`in-data-[selected=true]:text-accent-foreground`) gives the hint the row's own ink,
so it reads at full contrast. That class string is the growth, in the shared command chunk every route above loads. The
demos themselves load only on the kit site's own pages and add nothing to the docs site. CI's docs-build measured 8 B on
head 85cee92f and 9 B on de4c00b4 as main moved: gzip packs the same string a byte or two differently as the rest of the
chunk changes, so the 12 B declared covers that drift. No ceiling is raised.
