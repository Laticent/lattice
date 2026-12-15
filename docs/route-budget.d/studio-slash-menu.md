studio: +703

The Studio's boot grows by the chat's `/` names (studio-slash-menu): `SLASH_NAMES` and `PROMPT_ACTIONS` in
`studio-commands.ts`, which the shell loads at boot for `runFormatCode`. They sit beside `COMMAND_DESCRIPTIONS` so one
registry holds every verb, its description and its `/name`, and a new command cannot ship without all three (the
owner's design, 2026-12-15). CI measured +703 against main: the bundler moved the registry into a shared chunk (`progress` +965,
`studio-commands` -414), plus the `/` icon (`slash` +153) and the shell's getter for the chat (`StudioIsland` +57);
`feedback-intent` gave back 73 with `feedbackCommand` gone.
The menu itself (`SlashMenu.tsx`, `slash-actions.ts`) loads with the chat, not at boot. Every other route is +0.
