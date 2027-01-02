import { test } from './studio-fixture';
import { everyStep, playgroundSteps, stopHalfway, TOURS } from './tour-steps';

// Every step of every tour, on a tablet. The rules and the table are in tour-steps.ts; one file per screen, so the nightly's legs can share them.

test.use({ hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 600_000 });

for (const tour of TOURS) test(`every step of the ${tour} tour, tablet @mobile @webkit-tablet`, ({ page }) => everyStep(page, tour, 'tablet'));
for (const tour of TOURS) test(`every step of the ${tour} tour, tablet sideways @mobile`, ({ page }) => everyStep(page, tour, 'tabletSideways'));
// The tours with a beat on Present, Share or Stage, which the narrowest tablets keep elsewhere.
for (const tour of ['welcome', 'read', 'present', 'share'] as const) test(`every step of the ${tour} tour, iPad mini @mobile`, ({ page }) => everyStep(page, tour, 'tabletNarrow'));

test('a tour stopped half-way closes what it opened, tablet @mobile @webkit-tablet', ({ page }) => stopHalfway(page, 'tablet'));

test('every step of the Playground tour, tablet @mobile @webkit-tablet', ({ page }) => playgroundSteps(page, 'tablet'));
