# Rules

Stable IDs: never renumber, never reuse. A retired rule keeps its heading, marked RETIRED with the
date and why. Every rule states how it is enforced.

### R1 — A verification claim names its surface and carries an artifact from it

- **Core:** "Verified" names the real surface (a browser at a width, a device, the exported file, the
  deployed service) and links an artifact from it. A proxy (unit test, emulator, CI green) is named as
  a proxy. What nobody reached is marked UNVERIFIED.
- **Closes:** "CI is green." "It works on my machine." "The emulator is close enough." "The tool is
  not installed" (install it).
- **Enforced:** discipline; the pre-merge card's Evidence axis.
- **Born:** <date, incident>
- **Review:** <what would show it is no longer needed>

### R2 — A gate failure is a root cause to fix

- **Core:** Never skip a hook, disable a check, add an allowlist entry or loosen a budget to get green.
  If the gate is wrong, stop and ask.
- **Closes:** "It's a false positive." "Just this once." "I'll fix it in a follow-up."
- **Enforced:** <a hook that refuses --no-verify, or discipline>
- **Born:** <date, incident>
- **Review:** <condition>

### R3 — A test proves it can fail before it lands

- **Core:** Every new or changed test carries a failing arm, a repeat run and a run under load in the
  PR body. Retries are 0.
- **Closes:** "The test is obviously right." "It only flakes on CI." "A retry is harmless."
- **Enforced:** retries: 0 is gated; the evidence is discipline.
- **Born:** <date, incident>
- **Review:** <condition>

### R4 — The maker never grades its own change

- **Core:** An independent checker grades the pre-merge card from the artifacts; the maker's grade is
  never shown to it.
- **Closes:** "I reviewed it carefully." "It's a small change."
- **Enforced:** the card script refuses a self-grade.
- **Born:** <date, incident>
- **Review:** <condition>

<!-- Add rules only when an incident earns one. Five to eight is a good start. -->
