import { test } from './studio-fixture';
import { everyStep, playgroundSteps, stopHalfway, TOURS } from './tour-steps';

// Every step of every tour, on a phone. The rules and the table are in tour-steps.ts; one file per screen, so the nightly's legs can share them.

test.use({ hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 600_000 });

for (const tour of TOURS) test(`every step of the ${tour} tour, phone @mobile @webkit-phone`, ({ page }) => everyStep(page, tour, 'phone'));

test('a tour stopped half-way closes what it opened, phone @mobile @webkit-phone', ({ page }) => stopHalfway(page, 'phone'));

test('every step of the Playground tour, phone @mobile @webkit-phone', ({ page }) => playgroundSteps(page, 'phone'));
