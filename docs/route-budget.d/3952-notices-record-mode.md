studio: +260
playground: +260

lib/notify.ts gains its record mode: in a test, each notice is logged instead of drawn, so no toast covers what the
next step clicks (engineering/testing.md, "Toasts are off in tests"). The switch must live in the kernel that ships,
because the e2e suite tests the built site and turns it on with one storage key for every context. Given back first:
the error messages and the press registry moved to the test helpers, and each action's press rides its log entry, which
took the growth from 451 to about 250 bytes gzipped (measured on the built notify chunk, 10,352 → 10,150).
