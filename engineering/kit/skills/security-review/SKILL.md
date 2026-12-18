---
name: security-review
description: Use when a change touches outside input, auth, secrets, dependencies, paths, shell, queries or rendered user content, and at project start: threat model, sinks, secrets, supply chain.
license: Apache-2.0
---

# Security review

Agents write code that works on friendly input. Attackers do not send friendly input. This skill adds
the security lens at the three moments it is cheap: day one, design time, and before merge.

## Day one: write the threat model

A one-page `SECURITY.md` (or a section of the rules file) that answers:

- **What we protect**: user data, credentials, money, availability, the integrity of output.
- **Who attacks**: anonymous users, signed-in users acting beyond their rights, a malicious file or
  document, a compromised dependency, a prompt injected into model input.
- **Where untrusted data enters**: every request, upload, URL, message, file, environment value and
  model output.
- **The sinks**: where that data could do harm (below), and the one sanitizer or safe API each must
  go through.
- **How to report a vulnerability**, and who triages.

## The sink rule

**Untrusted content reaches a sink only through its named sanitizer or safe API.** One per sink type,
enforced by a gate where possible:

| Sink | Safe path |
|---|---|
| SQL or another query language | Parameterized queries only; no string building |
| Shell | An argument array, never a string through a shell |
| File paths | Resolve, then check the result is inside the allowed root |
| HTML, templates, the DOM | One sanitizer or contextual escaping; never raw insertion |
| Styles | A style sanitizer if users can supply any CSS |
| Redirects and outbound requests | An allowlist of hosts |
| Deserializers | Safe formats; never load untrusted pickles, YAML tags or `eval` |
| Logs and errors | No secrets, tokens or personal data |
| A model prompt | Treat model input from users as untrusted; never let it grant permissions |

A new allowlist entry carries its justification on the same line.

## Secrets

- None in code, tests, fixtures, logs, client bundles, issue text or commit history. A gate scans for
  key-shaped strings.
- Paid or privileged keys stay out of tests and out of anything shipped to users. Code that spends one
  is opt-in, capped, and never on the pull-request path.
- Rotate anything that ever touched a commit, even if the commit was rewritten.

## Dependencies

Before adding one: is there an existing module that does it? Is it maintained, licensed compatibly,
small, free of install scripts? Review lockfile changes like code: a bump that pulls in more than the
diff explains is a finding. Keep automated dependency updates on, and route security updates to an
owner the same day.

## Before merge

For any change that touches the items in this skill's description, spawn `security-reviewer` with the
diff and the threat model. Its findings stay open until a human decides; an agent never dismisses a
security finding or a scanner alert.

## What this does not replace

Static analysis and dependency scanning in CI, and a human review of anything touching auth or
payments. Run them; this skill makes sure someone reads what they say.
