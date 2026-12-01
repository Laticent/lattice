playground: +637
components: +643
getting-started: +643

PR 3645 loads the Studio's command palette body (cmdk and the command list) on first use. Its field wrapper,
ui/command.tsx, which the docs site's own search also uses, then leaves a shared chunk for one of its own:
about 640 B of chunk overhead on each of these routes, for Studio eager JS -5.4 KB more (CI on 6b33b16,
against main). The owner allowed it as declared (2026-11-30, command center event
719392ae-6e22-4708-82b3-6e857c468a72).
