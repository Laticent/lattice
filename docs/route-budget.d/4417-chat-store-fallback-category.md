playground: +7
home: +7
components: +7
getting-started: +7

The storage stats on the diagnostics panel (`storage-metrics.ts`, in `SiteDiagnostics` on every route) count the
Yjs chat store's localStorage fallback key, `lattice-studio-chatdoc-<deck>`, under AI chats instead of the "app"
catch-all; `storage-metrics.test.ts` requires every deck-content prefix to land in a named category. A shorter
shared prefix would also catch the `lattice-studio-chatmode` setting, so the match names both prefixes. The Studio
route itself is 2,032 B smaller than main: the chat store moved off its boot path (#4417).
