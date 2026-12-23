playground: +8
home: +8
components: +8
getting-started: +8

The ui kit's live demos (#4504) found the command palette's key hint at 3.8:1 on the highlighted row, under AA. One
Tailwind class in `ui/command.tsx` (`in-data-[selected=true]:text-accent-foreground`) gives the hint the row's own ink,
so it reads at full contrast; the class string is the 8 B, in the shared command chunk every route above loads. The demos
themselves load only on the kit site's own pages and add nothing to the docs site. Measured by CI's docs-build on this
PR's head 85cee92f against main 58ee9dc6. No ceiling is raised.
