studio: +737

The Studio's first-visit fixes from #3782 (PR #3812): the slide strip lifts toasts off its pills and the New
slide door (toast-lift.ts, in SlideRail), a lesson offer closes with its panel, and the shell listens for the
browser's refusal to keep storage and offers a backup. Given back first: the shell imported
storage-durability.ts statically for one idle-time ask, which cost 931 B; it now loads it with import() and
listens through storage-events.ts, which holds only the event's name. Measured by CI's docs-build: StudioIsland
+624, storage-events +67, toast-duration +46 (now a shared chunk). A local measure against an older main read
+354; its -380 on deck-preview-attrs was main's change, not this PR's.
