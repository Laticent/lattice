// The chat box's button bar: what only the live chat needs (MastroChat.tsx, SlashMenu.tsx, ChatAttach.tsx). The classes the
// loading skeleton shares stay in panel-shells.tsx, which rides the Studio's boot chunk; these do not need to.

/** One tool on the bar: a ghost `Button` at `icon-sm`, as the Studio's icon buttons are, quiet until hovered. */
export const CHAT_TOOL = 'text-muted-foreground hover:text-foreground';
/** A tool that is on (a menu open, a lock set, a mode other than Review). */
export const CHAT_TOOL_ON = 'bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]';
