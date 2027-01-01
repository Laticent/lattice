// The view model the Live panel, lobby and header pill draw from. Pure data, so the same
// components can render a real Tavola session or a test fixture.
// See engineering/decisions/2026-10-06-studio-live-collaboration.md §4–§5.

/** A person's role. `host` is the one who shared the link. */
export type LiveRole = 'host' | 'edit' | 'view';

/** One of the four session colors, by admission order — `var(--cat-<N>)`. */
export type LiveColor = 1 | 2 | 3 | 4;

export type LivePerson = {
	id: string;
	name: string;
	color: LiveColor;
	role: LiveRole;
	/** This browser's own row. */
	me?: boolean;
	/** 0-based index into the full deck, or null before the first report. */
	slide: number | null;
	/** Typed in the last couple of seconds. */
	editing: boolean;
	/** What they are doing in the Studio, when they share it (not for this browser's own row). */
	doing?: LiveDoing;
	/** Where they are in the settings, in words ("in Deck · Brand", "in Setup · AI"), when they share it. */
	at?: string;
	/** The settings row they changed a moment ago ("changed Theme"): the row's name, never its value. */
	changed?: string;
	/** `off`: not on the call (no mic shown). `muted`: on the call, muted. */
	mic: 'off' | 'muted' | 'on' | 'speaking';
	/** Their connection dropped a moment ago and they have not come back yet (a phone that
	 *  backgrounded the tab, a network blip). Shown dimmed, not removed: "left" is for leaving. */
	away?: boolean;
	/** The line to them is open and carries nothing just now: what you change may not have arrived. It heals by itself. */
	stuck?: boolean;
	/** How this browser reaches them: one network, direct across networks, or through a relay.
	 *  `detail` is the raw candidate pair ("srflx→host (udp)"). Absent until the first read. */
	link?: { kind: 'local' | 'direct' | 'relay'; detail: string };
	/** How their call audio is doing, while both of you are on the call. Absent until it can be measured. */
	/** They chose not to share which slide they are on. */
	slideHidden?: boolean;
	/** How loud this browser plays them (1 = as it arrives, up to 2), while you are on the call and hear them. */
	volume?: number;
	quality?: { inKbps?: number; lostPct?: number; jitterMs?: number; sendKbps?: number };
};

/** "64 kbit/s · 0.4 % lost · 18 ms jitter" — what the person's menu says about the call audio they send you. */
export function qualityLine(q: NonNullable<LivePerson['quality']>): string {
	const parts: string[] = [];
	if (q.inKbps !== undefined) parts.push(`${Math.round(q.inKbps)} kbit/s`);
	if (q.lostPct !== undefined) parts.push(`${q.lostPct < 10 ? q.lostPct.toFixed(1) : Math.round(q.lostPct)} % lost`);
	if (q.jitterMs !== undefined) parts.push(`${Math.round(q.jitterMs)} ms jitter`);
	return parts.join(' · ');
}

/** `inCall`: the microphone is captured and sent. `denied`: the browser refused the microphone
 *  (the panel says how to allow it). `devices`: the microphones to pick from (labels appear once
 *  permission is given). */
/** What this person lets the others see of them. All on by default. */
export type LiveShare = { cursor: boolean; slide: boolean; typing: boolean; doing: boolean; pointer: boolean };

/** The Studio panels and views a member can be in, as presence carries them (2026-10-20-live-uniform-experience.md
 *  §7.6). The AI Chat panel is never one: what someone asks the AI is theirs. */
export type LivePanelId = 'coach' | 'lenses' | 'library' | 'live';
export type LiveViewId = 'compose' | 'foundry' | 'article';
/** What a member is doing in the Studio: activity, shown to everyone, followed by whoever follows them. */
/** `asking`: an AI chat turn is in flight. What is asked never leaves the browser (§5.3). */
export type LiveDoing = { panel: LivePanelId | null; view: LiveViewId; presenting: boolean; asking?: boolean };
/** What a chat line can carry besides text (§5.3): an AI edit someone applied, by slide (1-based, empty
 *  for the front matter), or one AI chat turn its owner shared. The receiver writes the words. */
export type LiveNote = { k: 'ai-edit'; slides: number[] } | { k: 'ai-turn'; ask: string; answer: string };
/** A remote pointer over the slide, in the slide's own coordinates (0..1 each way). */
export type LivePointer = { id: string; name: string; color: LiveColor; slide: number; x: number; y: number; clickAt: number };
/** What the pointer overlay reads: the others' pointers, and this browser's own to send. */
export type LivePointerSource = {
	subscribe: (cb: (pointers: LivePointer[]) => void) => () => void;
	send: (p: { slide: number; x: number; y: number; click?: boolean } | null) => void;
};

export type LiveCall = { inCall: boolean; muted: boolean; denied: boolean; devices: Array<{ id: string; label: string }>; device: string | null; highFidelity: boolean;
	/** How loud this browser sends, 0–2 (1 = as captured). */
	micLevel: number;
	/** Whether this browser can shape the send (Web Audio is there): false means the level control cannot act. */
	canShapeMic: boolean;
	/** The send has stopped flowing (the audio context was suspended, e.g. by a phone call): others hear silence. */
	stalled: boolean;
	/** One volume for everyone, 0–2 (1 = as it arrives), multiplied into each person's. */
	masterVolume: number;
	/** The speakers this browser can play to, the chosen one ('' or null = the system default), and whether it can choose at all (not Safari). */
	outputs: Array<{ id: string; label: string }>;
	output: string | null;
	canPickOutput: boolean;
};

export type LiveKnock = { id: string; name: string; at: number };

export type LiveChatLine =
	/** `at` is session time (the host's clock, Tavola `now()`), shown in the viewer's own zone. */
	| { kind: 'message'; id: string; from: string; color: LiveColor; text: string; at: number; mine: boolean; pending?: boolean; note?: LiveNote }
	| { kind: 'system'; id: string; text: string; at: number };

export type LiveView = {
	/** `idle` = no session; `live` = in one. (The guest's pre-admission states belong to the lobby.) */
	status: 'idle' | 'live';
	isHost: boolean;
	startedAt: number | null;
	link: string | null;
	linkRole: 'edit' | 'view';
	autoAdmit: boolean;
	people: LivePerson[];
	waiting: LiveKnock[];
	cap: number;
	chat: LiveChatLine[];
	/** The id this browser is following, if any. */
	following: string | null;
	/** The host dropped; guests keep editing but nobody new can join until it returns or the heir
	 *  takes over. */
	hostAway: boolean;
	/** Who hosts while the host's connection is down (until the host is back): a name, 'you', or
	 *  null (nobody can: no other member may edit). */
	heir: string | null;
	/** Whether calls work here (S4): the connection carries media and the browser can capture audio.
	 *  False hides every mic control rather than showing dead ones. */
	audio: boolean;
	/** This browser's side of the call. */
	call: LiveCall;
	/** What you let the others see of you. */
	share: LiveShare;
	/** View-only members read the chat but cannot post (their document changes are never sent). */
	canChat: boolean;
	/** Names of the people typing a chat message right now (never this browser). */
	typing: string[];
	/** Host: its own Library records the deck uses that the session does not have yet, each with a
	 *  Share button (2026-10-20-live-uniform-experience.md §6 rule 6). It stays until shared, so a
	 *  missed prompt is never a silent difference between screens. */
	unshared: LiveUnshared[];
	/** How many of this person's comments on the deck the session does not have yet (slice 6). */
	unsharedComments: number;
	/** Host: it is presenting to everyone. Member: who presents to everyone and where they are, or null. */
	presentingToAll: boolean;
	present: LivePresent | null;
};

/** Where the presenter is in Present (§7.2): the rendered slide in their lens, the page of a split slide,
 *  and the lens. Every member renders the same deck, so the same index is the same slide. */
/** `step` is the shown slide's step of a `_build` / `_focusSteps` walk (2026-11-09-steps-as-a-behavior.md); absent at rest. */
export type LiveTransport = { idx: number; page: number; lens: string; hash?: string; voice?: boolean; step?: number };
/** One narration sentence as it travels: compressed audio and its type. */
export type LiveClip = { bytes: Uint8Array; mime: string; lead?: number };
export type LivePresent = LiveTransport & { by: string };

/** One of the host's records the others do not have: a theme, a finish, a custom component, or the
 *  host's saved site palette offered as the session's look. `tooLarge` cannot be shared. */
export type LiveUnshared = { key: string; kind: 'theme' | 'finish' | 'component' | 'look'; name: string; tooLarge?: boolean };

export type LiveActions = {
	start: (name: string) => void;
	/** Host: share one of its records (a `LiveUnshared` key) with the session. */
	shareRecord: (key: string) => void;
	/** Member: join (or rejoin) the presentation that is running. */
	joinPresent: () => void;
	/** Host: start or stop presenting to everyone. */
	presentToEveryone: (on: boolean) => void;
	/** Host, presenting to everyone: where its Present is now. */
	presentTransport: (t: LiveTransport) => void;
	/** Host, presenting to everyone with Voice on: how to answer a member's request for the clip of one sentence,
	 *  named by the hash of its text. It must serve only what this device already holds, and never synthesize,
	 *  because a peer must not spend the presenter's key (live-uniform note §6 rule 7). `null` stops serving. */
	serveClips: (serve: ((hash: string) => Promise<LiveClip | null>) | null) => void;
	/** Member following a presentation with narration: the presenter's clip for the sentence with this hash and
	 *  this many characters. Resolves null when it never comes. Held in memory only, for this presentation. */
	askClip: (hash: string, textLen: number, signal?: AbortSignal) => Promise<LiveClip | null>;
	/** Mix a live stream into what this browser sends on the call (the presenter's narration), or take
	 *  the last one out (null). It waits for the call if there is none yet. */
	mixIntoCall: (stream: MediaStream | null) => void;
	/** Host: play a shipped tour on every member's screen at once (§7.5). `sent` when it went to the room;
	 *  `solo` when there is no room to send it to (play it here only); `presenting` while presenting to
	 *  everyone, and `wait` right after another tour started, when nothing plays. */
	tourForEveryone: (tourId: string) => 'sent' | 'solo' | 'presenting' | 'wait';
	/** Tell the session this browser applied an AI edit, by the slides it changed (§5.3). */
	noteAiEdit: (slides: number[]) => void;
	/** Share one AI chat turn with the session, as a card in the people chat (§5.3). */
	shareAiTurn: (turn: { ask: string; answer: string }) => void;
	/** Comments (slice 6): this person added, resolved or deleted one on the bound deck. */
	commentAdded: (c: { id: string; slide: number; body: string; createdAt: number }) => void;
	commentResolved: (id: string, resolved: boolean) => void;
	commentDeleted: (id: string) => void;
	/** Whether this person may delete a comment: its writer or the host, for a shared one. */
	mayDeleteComment: (id: string) => boolean;
	/** Share this person's comments the session does not have yet (written before it started). */
	shareComments: () => void;
	/** Resolves whether the link reached the clipboard. */
	copyLink: () => Promise<boolean>;
	setLinkRole: (r: 'edit' | 'view') => void;
	setAutoAdmit: (on: boolean) => void;
	admit: (id: string) => void;
	deny: (id: string) => void;
	remove: (id: string) => void;
	setRole: (id: string, r: 'edit' | 'view') => void;
	follow: (id: string | null) => void;
	bringEveryone: () => void;
	/** Join the call (first time), else mute or unmute. */
	toggleMic: () => void;
	leaveCall: () => void;
	pickMic: (deviceId: string) => void;
	/** Send this browser's audio with voice processing off and a higher rate (music, a demo). */
	setHighFidelity: (on: boolean) => void;
	/** How loud to send your own microphone, 0–2 (1 = as captured). Kept across calls in this tab. */
	setMicLevel: (level: number) => void;
	/** Choose what the others see of you: your cursor, your slide, when you are typing. Kept for this tab. */
	setShare: (patch: Partial<LiveShare>) => void;
	/** Copy the connection timeline (state changes, restarts, paths) for a bug report. Resolves whether it reached the clipboard. */
	copyLog: () => Promise<boolean>;
	/** Change the name others see (the host cleans it and may ignore a rapid second change). */
	rename: (name: string) => void;
	/** One volume for everyone you hear, 0–2. */
	setMasterVolume: (volume: number) => void;
	/** Play call audio through this speaker (where the browser allows it). */
	pickOutput: (deviceId: string) => void;
	/** The level of what you are sending now, 0–1, for the meter. Cheap: call it on a frame. */
	inputLevel: () => number;
	/** How loud to play one person, 0–2 (1 = as it arrives). Kept for this session. */
	setVolume: (id: string, volume: number) => void;
	end: () => void;
	leave: () => void;
	sendChat: (text: string) => void;
	/** The chat draft changed: tells the others you are typing (throttled by the controller). */
	chatTyping: () => void;
	goToSlide: (index: number) => void;
};

/** What the guest sees before the host lets them in (§4.2). */
export type LobbyView = {
	stage: 'connecting' | 'ready' | 'waiting' | 'denied' | 'host-absent' | 'outdated' | 'full' | 'bad-link';
	title: string | null;
	hostName: string | null;
	slides: number | null;
	theme: string | null;
	name: string;
};

export type LobbyActions = {
	setName: (name: string) => void;
	knock: () => void;
	cancel: () => void;
	retry: () => void;
};

export const IDLE_VIEW: LiveView = {
	status: 'idle',
	isHost: false,
	startedAt: null,
	link: null,
	linkRole: 'edit',
	autoAdmit: false,
	people: [],
	waiting: [],
	cap: 4,
	chat: [],
	following: null,
	hostAway: false,
	heir: null,
	audio: false,
	share: { cursor: true, slide: true, typing: true, doing: true, pointer: true },
	call: { inCall: false, muted: false, denied: false, devices: [], device: null, highFidelity: false, micLevel: 1, canShapeMic: false, stalled: false, masterVolume: 1, outputs: [], output: null, canPickOutput: false },
	canChat: true,
	typing: [],
	unshared: [],
	unsharedComments: 0,
	presentingToAll: false,
	present: null,
};

/** How much text a live session holds (#4874). A newcomer gets all of it in one message (Tavola's MAX_MESSAGE, 16 MB), with what
 *  Yjs keeps beside it. */
export const MAX_DECK_BYTES = 15 * 1024 * 1024;
/** The deck that is shared, or would be, is over what one message can carry. Making it smaller mends it: the members compare. */
export const DECK_TOO_BIG = { message: 'This deck is too big for a live session', description: "It's over 15 MB. New people may not be able to open it, and the others may not get your changes. Make the deck smaller and everyone gets everything." };

/** The CSS color for a session color. The chart categorical hues are the palette's own, so a
 *  person's color re-themes with the deck's palette and mode (HARD RULE #3). */
const LIVE_COLOR_VAR: Record<LiveColor, string> = { 1: 'var(--cat-1)', 2: 'var(--cat-2)', 3: 'var(--cat-3)', 4: 'var(--cat-4)' };
export const liveColor = (c: LiveColor) => LIVE_COLOR_VAR[c];
/** The same color washed for a selection highlight behind text. */
const LIVE_COLOR_LIGHT: Record<LiveColor, string> = {
	1: 'color-mix(in srgb, var(--cat-1) 28%, transparent)',
	2: 'color-mix(in srgb, var(--cat-2) 28%, transparent)',
	3: 'color-mix(in srgb, var(--cat-3) 28%, transparent)',
	4: 'color-mix(in srgb, var(--cat-4) 28%, transparent)',
};
export const liveColorLight = (c: LiveColor) => LIVE_COLOR_LIGHT[c];

/** "Sharmarke" → "S", "Amina Hassan" → "AH". */
export function initials(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return '?';
	return (parts.length === 1 ? parts[0].slice(0, 1) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** "slide 6", "#6" → 5 (0-based); used to turn chat text into jump chips. */
export const SLIDE_REF = /(?:\bslide\s+|#)(\d{1,3})\b/gi;

export function elapsed(since: number, now: number): string {
	const s = Math.max(0, Math.floor((now - since) / 1000));
	const hh = Math.floor(s / 3600);
	const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
	const ss = String(s % 60).padStart(2, '0');
	return hh ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** The people a change does not reach just now. */
export const poorLines = (people: LivePerson[]): string[] => people.filter((p) => p.stuck && !p.away).map((p) => p.name);
