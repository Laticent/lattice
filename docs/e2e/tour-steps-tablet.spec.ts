import { test } from './studio-fixture';
import { everyStep, TOURS } from './tour-steps';

// Every step of every tour, on a tablet. The rules and the table are in tour-steps.ts; one file per screen, so the nightly's legs can share them.

test.use({ hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 300_000 });

for (const device of ['tablet', 'tabletSideways'] as const) for (const tour of TOURS) test(`every step of the ${tour} tour, ${device} @mobile`, ({ page }) => everyStep(page, tour, device));
