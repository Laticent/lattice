studio: +17
playground: +18

`lib/notify.ts` gains `noticesRecorded()`, the one switch both toasts and Present's first-run tip obey in tests
(#15: no second mechanism). It is eager because notify.ts is: the tip reads the same log a toast does. The bytes are
the export and its one-line body (measured by CI's check-route-budget on 0923373: notify +16, the islands +1 and +2).
