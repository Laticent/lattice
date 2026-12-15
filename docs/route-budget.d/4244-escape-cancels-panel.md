studio: +199
playground: +19
home: +19
components: +19
getting-started: +19

Escape cancels a live-edit panel (#4244, Pentimento §4): the shell opens a Filo edit session for the link panel and the
slide editor popup, Compose tags the panel's writes, and a cancel lands as a history move with an Undo note
(`StudioIsland` +180). The other +19 on every route is `PanelSheet` passing `onEscapeKeyDown` through to its sheet, so
a phone-width editor can cancel too; the shared panel module ships on each of these pages.
