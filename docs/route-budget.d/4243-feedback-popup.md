studio: +57

The Studio's boot grows by the `/feedback` command and the feedback popup's wiring (#4243): `feedbackCommand` and
`openFeedback` in `lib/feedback-intent.ts`, the shell's listener and its lazy `loadErrorLog`. The heavy parts load
later: the chat's guard (`lib/feedback-guard.ts`) with the chat agent, and the "Attach the error log" box
(`FeedbackAttachLog.tsx`) only when the popup opens in the Studio.
