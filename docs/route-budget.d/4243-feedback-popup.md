studio: +196

The Studio's boot grows by the `/feedback` command and the feedback popup's wiring (#4243): `feedbackCommand` and
`openFeedback` in `lib/feedback-intent.ts`, the shell's listener and its lazy `loadErrorLog`. The heavy parts load
later: the chat's guard (`lib/feedback-guard.ts`) with the chat agent, and the "Attach the error log" box
(`FeedbackAttachLog.tsx`) only when the popup opens in the Studio.

The rest of the +196 is the popup's own fixes from the card checker: `feedbackIssueFits` and the log wrapper, so an
attached log is cut to fit GitHub's link and shown exactly as it goes, and the disclosure line that names the deck and
theme sent along. They stay in the popup because the link is built as the person types; the fitting itself
(`fitLog`) is in the lazy `FeedbackAttachLog.tsx`, and the check that keeps a cut draft. Every other route is +0.
