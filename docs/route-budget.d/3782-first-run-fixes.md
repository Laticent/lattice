studio: +354

The Studio's first-visit fixes from #3782 (PR #3812): the slide strip lifts toasts off its pills and the New
slide door (toast-lift.ts, in SlideRail), a lesson offer closes with its panel, and the shell listens for the
browser's refusal to keep storage and offers a backup. Given back first: the shell imported
storage-durability.ts statically for one idle-time ask, which cost 931 B; it now loads it with import() and
listens through storage-events.ts, which holds only the event's name. Measured locally against a0024aeb with
the gate's own check: StudioIsland +614, storage-events +67, toast-duration +46 (now a shared chunk),
deck-preview-attrs -380.
