studio: +387
The Studio's strip for a deck's pictures from other sites now IMPORTS them (#4042, the owner's ruling on #3581): "Import them" with a busy state, and the call that hands the work to the on-demand import module and applies its rewrite as one undoable step. The fetch, the frame client and the importer all load on demand; only the strip and that call ride the startup JavaScript. Inside the plan's approved /studio/ allowance (+4096 B, #3581).
Given back first: the strip's old two-state copy and its separate load handler went with the change.
