studio: +303
playground: +269
A notice's time starts once it can be seen (#4757): `lib/notify.ts` watches a new notice each frame until it stands at full opacity, then gives it its time, and runs a delete's purge on the same clock (`onLapse`). Every page that raises notices loads that file at startup, so it cannot wait. The Studio's boot pass grows by 33 of its 303 bytes. Given back first: the two deletes dropped their own timers. Measured by CI's route budget at 431e4194. Every other route +0.
