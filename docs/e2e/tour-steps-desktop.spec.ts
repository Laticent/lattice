import { test } from './studio-fixture';
import { everyStep, playgroundSteps, stopHalfway, TOURS } from './tour-steps';

// Every step of every tour, on a desktop. The rules and the table are in tour-steps.ts; one file per screen, so the nightly's legs can share them.

test.describe.configure({ timeout: 600_000 });

for (const tour of TOURS) test(`every step of the ${tour} tour, desktop @gecko`, ({ page }) => everyStep(page, tour, 'desktop'));

test('a tour stopped half-way closes what it opened, desktop @gecko', ({ page }) => stopHalfway(page, 'desktop'));

test('every step of the Playground tour, desktop @gecko', ({ page }) => playgroundSteps(page, 'desktop'));
