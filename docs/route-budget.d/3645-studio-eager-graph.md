playground: +980
components: +124

PR 3645 takes the AI model layer (architect.ts with fuse.js), the Coach, the srcdoc builder and its
reference tables, the voice catalog, the mobile drawer and the crash sheet off the Studio's startup
graph: Studio eager JS -58.6 KB, home -18.3 KB. fuse.js is now shared by the lazy AI layer and the
playground's and components pages' component search, so it ships as its own chunk, and a few small
shared modules regrouped: chunk overhead of +980 B on playground and +124 B on components, on top of
the earlier declarations (measured against 231c668). The owner allowed it as declared (2026-11-30,
command center event f5ad9c7d-c043-4e04-b65d-084361ba75db).
