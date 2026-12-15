studio: +600

The Studio's boot grows by the chat's `/` names (studio-slash-menu): `SLASH_NAMES` and `PROMPT_ACTIONS` in
`studio-commands.ts`, which the shell loads at boot for `runFormatCode`. They sit beside `COMMAND_DESCRIPTIONS` so one
registry holds every verb, its description and its `/name`, and a new command cannot ship without all three (the
owner's design, 2026-12-15). Measured: the chunk grows by 511 gzip bytes; the rest is the shell's getter for the chat.
The menu itself (`SlashMenu.tsx`, `slash-actions.ts`) loads with the chat, not at boot. Every other route is +0.
