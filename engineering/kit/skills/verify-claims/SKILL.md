---
name: verify-claims
description: Use before saying anything works, is fixed, tested or verified: name the surface you checked, attach the artifact from it, and mark every surface you did not reach UNVERIFIED.
license: Apache-2.0
---

# Verify claims: surface and artifact

The commonest false statement an agent makes is "verified". It usually means "a unit test passed" or
"CI is green", while the claim was about a phone, an export, a browser, a real API or a real user's
path. This skill makes every verification claim checkable.

## The rule

**A verification claim names its surface and carries an artifact from it.**

- **Surface**: the real place the behavior happens. A browser engine at a width, a device, the
  exported file, the deployed service, the CLI on a clean machine, the database after migration.
- **Artifact**: something a reader can inspect without trusting you. A screenshot, a recording, the
  command and its output, a file's bytes or hash, a log excerpt, a test run's report.
- **A proxy is not the surface.** CI green verifies what CI runs. A unit test, a mock, a headless
  browser, an emulator and a synthetic harness verify only what they exercise. Say "unit-tested",
  "emulated", "CI green", never "verified", when that is what you have.
- **"Not installed" is not "unreachable".** If the tool to reach the surface can be installed or
  run here, install it and run it. A surface is unreachable only when nothing you can run reaches it
  (real hardware, a third party's production, a human's taste).

## The labels

Use these words exactly, in PR bodies, cards, handoffs and chat:

| Label | Means |
|---|---|
| **VERIFIED on <surface>** | You drove that surface and the artifact is attached or linked. |
| **TESTED by <proxy>** | A test or harness passed; name it. Not a claim about the real surface. |
| **UNVERIFIED** | Nobody reached this surface. Say why, and who or what could. |
| **NOT TRACED** | You did not follow this far. Not traced is not false: say what would settle it. |

Every report that claims verification ends with what was covered and what was not. That section is
never silently empty: "nothing left unverified" is a claim and needs the same evidence.

## Plan the surfaces from the diff

Before verifying, list the surfaces the change can reach, from the changed paths, not from memory:

1. Read `.agentic/project.json` → `surfaces`: a map from path patterns to the surfaces they prove
   and the command for each. If it is missing, write one (the `bootstrap` skill has the template).
2. For every changed path, collect its surfaces. A path no pattern matches is a gap in the map: add
   it, and say so.
3. Drive each surface with its command. Save each artifact where the PR can link it.
4. Anything you could not drive goes in the report as UNVERIFIED with the reason.

A script can do steps 1 and 2: `node <plugin>/scripts/evidence-plan.mjs` prints the table.

## Look at it

For anything a person sees (a screen, a page, a document, an image, a chart, an email), "it renders"
is the floor. Render it at every size and mode you ship, open the image, and look. Compare against
the previous version when one exists, old above new. A visual claim with no image is UNVERIFIED.

## What a verified claim looks like

> **VERIFIED** on Chromium 390px and 1440px, light and dark: screenshots in the PR comment.
> **TESTED by** the unit suite (412 passed). **UNVERIFIED** on Safari on a real iPhone: no device
> here; the WebKit engine at 390px was driven instead and passed.

## Failure modes this prevents

- "Fixed" on a bug whose reproduction was never re-run after the fix.
- "Works on mobile" from a desktop browser with a narrow window.
- A clean report that hides an unexamined surface because nobody wrote the "not covered" section.
- Asking the human to "try it" on a surface a runner here could have reached.

`<plugin>` is this plugin's own folder: two levels up from this skill's base directory
(`skills/<name>/`), the path Claude Code shows when it loads the skill.
