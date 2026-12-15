// The Studio chat agent's wiring — the cloud-tier half of `chatComplete`.
//
// Its own module so the agent (the loop, the tools, the doc shelf, the prompt builders) is
// not startup JavaScript: `mastro.ts` imports it on the first chat turn (route budget,
// studio eagerJsGz). The pure kernel is `mastro-agent.ts`; this file binds it to the
// model, the spend gate and the Studio's prompt voice.
// See engineering/decisions/2026-10-05-studio-chat-agent.md.

import { getSpendDeck } from '@/components/studio/ai/spend.js';
import { FRONT_MATTER_KEYS } from '../../lib/front-matter-keys';
// ONLY LAZY-ONLY MODULES ARE IMPORTED HERE. Vite writes every chunk a lazily imported
// module statically needs into the IMPORTER's preload map — and the importer is the eager
// `mastro` chunk. Importing `mastro.ts`, `front-matter` or the palettes from here put
// ~95 chunk names (the whole Studio) into startup JavaScript, ~2KB gz on a route already
// over its soft budget; importing them DYNAMICALLY instead made the bundler re-split shared
// chunks and cost more. So everything the startup code already holds is passed in through
// `init(deps)` by `mastro.ts`, and only this feature's own modules are imported.
import { assetManifest, libraryPromptTokens } from './agent-assets';
import { createAgentAssets } from './agent-assets-browser';
import { agentLibrary } from './agent-library';
import { type ChatAction, DEFAULT_CHAT_MODE, modeBrief } from './chat-actions';
import { VIDEO_TOKENS, withPhotos } from './chat-photo-parts';
import { THINKING } from './chat-status';
import { boundTrace } from './chat-trace';
import type { FitScope } from './draft-fit';
import type { ChatGrounding, ChatOptions, ChatResult, ChatTurn, MastroModel, ORPrice, ProposedEdit } from './mastro';
import { type AgentComplete, type AgentComponent, type AgentRawEdit, bindKernel, buildAgentSystem, chatOfferedTools, createToolbox, type DeckCheck, deckBrief, deckForTurn, describeEdit, type KernelDeps, runAgentLoop, type ToolCall } from './mastro-agent';
import { describeModelError, MODEL_ERROR } from './model-error';
import { boundedCatalog, priceRound, resolvePictureTokens } from './picture-tokens';
import type { ContentPart, MsgContent, ReferenceDoc } from './reference-doc';
import type { ChatTrace } from './studio-store';

type Arch = typeof import('./mastro');
type Spend = typeof import('@/components/studio/ai/spend.js');
type Core = Awaited<ReturnType<typeof import('@/playground/authoring-door.js')['loadAuthoring']>>;
type Ref = typeof import('./reference-doc');

/** What `mastro.ts` hands over: everything the agent needs that startup code already loaded. */
export type ChatAgentDeps = KernelDeps &
	Pick<Spend, 'adjustSpend' | 'recordSpend'> &
	Pick<Core, 'deckCanon' | 'deckProfiles'> &
	Pick<Arch, 'applyEditsChecked' | 'CHAT_MAX_TOKENS' | 'cloudBudgetBlock' | 'estimateUsd' | 'estTokens' | 'FACT_GUARD' | 'TRUNCATION_NOTE' | 'withStudioVoice'> &
	Pick<Ref, 'groundMessages' | 'refDocsTokens'> & {
		FINISHES: typeof import('./finish-catalog')['FINISHES'];
		BUILTIN_PALETTES: typeof import('./palettes')['BUILTIN_PALETTES'];
		deckOutputLang: typeof import('./studio-language')['deckOutputLang'];
	};

let adjustSpend: Spend['adjustSpend'];
let recordSpend: Spend['recordSpend'];
let deckCanon: Core['deckCanon'];
let deckProfiles: Core['deckProfiles'];
let applyEditsChecked: Arch['applyEditsChecked'];
let CHAT_MAX_TOKENS: Arch['CHAT_MAX_TOKENS'];
let cloudBudgetBlock: Arch['cloudBudgetBlock'];
let estimateUsd: Arch['estimateUsd'];
let estTokens: Arch['estTokens'];
let FACT_GUARD: Arch['FACT_GUARD'];
let TRUNCATION_NOTE: Arch['TRUNCATION_NOTE'];
let withStudioVoice: Arch['withStudioVoice'];
let FINISHES: ChatAgentDeps['FINISHES'];
let BUILTIN_PALETTES: ChatAgentDeps['BUILTIN_PALETTES'];
let groundMessages: Ref['groundMessages'];
let refDocsTokens: Ref['refDocsTokens'];
let deckOutputLang: ChatAgentDeps['deckOutputLang'];

let ready: Promise<void> | null = null;
/** Bind the dependencies. `mastro.ts` awaits this before any other use. */
export function init(d: ChatAgentDeps): Promise<void> {
	if (!ready) {
		bindKernel(d);
		({ adjustSpend, recordSpend, deckCanon, deckProfiles, applyEditsChecked, CHAT_MAX_TOKENS, cloudBudgetBlock, estimateUsd, estTokens, FACT_GUARD, TRUNCATION_NOTE, withStudioVoice, FINISHES, BUILTIN_PALETTES, groundMessages, refDocsTokens, deckOutputLang } = d);
		ready = Promise.resolve();
	}
	return ready;
}

// The agent's static system prompt, memoized on the catalog it indexes: the catalog
// arrives once per page (or once more when a local component is saved), and a byte-stable
// prefix is what lets the 1h cache breakpoint hit turn after turn.
let agentSystemMemo: { catalog: unknown[]; text: string } | null = null;
function agentSystem(catalog: unknown[]): string {
	if (agentSystemMemo?.catalog === catalog) return agentSystemMemo.text;
	const text = buildAgentSystem({
		canon: deckCanon.DECK_CANON,
		catalog: catalog as AgentComponent[],
		frontMatterKeys: FRONT_MATTER_KEYS,
		themes: [...BUILTIN_PALETTES],
		finishes: FINISHES.filter((f) => f.name !== 'none'),
	});
	agentSystemMemo = { catalog, text };
	return text;
}

/** The deck's per-slide word budget and the profile it comes from, read off the Coach's
 *  scorecard so the agent and the Coach hold the deck to the same bar. */
function agentBudget(grounding?: ChatGrounding): { slideWordBudget: number; profileLabel: string } {
	const prof = grounding?.scorecard?.profile as { key?: string; label?: string } | undefined;
	const rec = (deckProfiles.getProfile?.(prof?.key ?? 'general') ?? deckProfiles.PROFILES?.general) as { slideWords?: number; label?: string } | null;
	return { slideWordBudget: rec?.slideWords ?? 70, profileLabel: prof?.label ?? rec?.label ?? 'General' };
}

/** The agent's two system halves — exported so the cost readout prices the same prompt. */
/** The author's place, read once; a throwing reader never breaks a turn. */
function readFocus(grounding?: ChatGrounding): { slide: number; line?: string } | null {
	try {
		return grounding?.focus?.() ?? null;
	} catch {
		return null;
	}
}

export function agentSystemParts(source: string, grounding?: ChatGrounding, factGuard = '', assetsBlock = ''): { staticPrefix: string; dynamicTail: string } {
	const budget = agentBudget(grounding);
	const brief = deckBrief(source, { ...budget, findings: grounding?.findings, checks: grounding?.checks, focus: readFocus(grounding) });
	// The Library manifest changes whenever a photo is added or captioned, so it rides in the
	// tail with the deck brief, never in the cached prefix.
	return { staticPrefix: agentSystem(grounding?.catalog ?? []), dynamicTail: `\n\n${brief}${assetsBlock ? `\n\n${assetsBlock}` : ''}${factGuard}` };
}

/** Can the selected OpenRouter model read images? From the model catalog, which the picker has
 *  already fetched; unknown reads as no, so the agent never promises a look it cannot take. */
function modelSeesImages(model: MastroModel, catalog: { id: string; vision?: boolean }[]): boolean {
	try {
		const id = model.openRouterModel();
		return !!catalog.find((m) => m.id === id)?.vision;
	} catch {
		return false;
	}
}

/** A message's text for the budget gate. A picture counts as a per-model charge (picture-tokens.ts), not as the
 *  base64 that carries it (one thumbnail is ~40K characters). */
/** The cached prompt tokens a usage block reports, or null when it reports none. OpenRouter and OpenAI put them in
 *  `prompt_tokens_details.cached_tokens`; Anthropic's own key reports `cache_read_input_tokens`. A block with neither is
 *  unknown, never 0 (#3533 S02). */
export function cachedOf(u: { prompt_tokens_details?: { cached_tokens?: unknown } | null; cache_read_input_tokens?: unknown } | null | undefined): number | null {
	const v = u?.prompt_tokens_details?.cached_tokens ?? u?.cache_read_input_tokens;
	if (v == null || v === '') return null;
	const n = Number(v);
	return Number.isFinite(n) && n >= 0 ? n : null;
}

function budgetText(m: { content?: unknown; tool_calls?: unknown }): { text: string; images: number } {
	let images = 0;
	const c = m.content;
	const parts = Array.isArray(c) ? c : [];
	images = parts.filter((p) => (p as { type?: string })?.type === 'image_url').length;
	const text = typeof c === 'string' ? c : Array.isArray(c) ? parts.map((p) => ((p as { type?: string })?.type === 'image_url' ? '[image]' : (p as { type?: string })?.type === 'video_url' ? '[video]' : JSON.stringify(p))).join('') : JSON.stringify(c ?? '');
	return { text: text + (m.tool_calls ? JSON.stringify(m.tool_calls) : ''), images };
}

export async function chatAgent(model: MastroModel, history: ChatTurn[], source: string, docs: ReferenceDoc[] | undefined, opts: ChatOptions | undefined): Promise<ChatResult | null> {
	const grounding = opts?.grounding;
	const last = history[history.length - 1];
	// The model catalog, read at most once a turn and only when something needs it (the vision check, an alias lookup). It is fetched when a model
	// connects (mastro-model.js), so this normally finds it loaded; the wait is bounded (4 s) so a stalled fetch cannot hold the turn. The budget
	// gate waits for the price itself (cloudBudgetBlock), in stop mode with a cap.
	let catalogOnce: ReturnType<typeof boundedCatalog> | null = null;
	const catalog = () => (catalogOnce ??= boundedCatalog(model));
	// Started now, not awaited: the end-of-turn window lookup reads it, and on a turn that never needed the catalog it would otherwise be
	// the FIRST call and hold the reply for up to its 4 s bound.
	void catalog().catch(() => {});
	// This turn's charges book under the deck it was sent from, even if the author switches decks before it ends.
	const turnDeck = getSpendDeck();
	// The Library is read once per turn. A failed read is an empty Library, never a failed turn.
	// One instance per turn: it reads the shelf (every photo's bytes) once and serves list, thumbnails and
	// captions from that read, instead of one full read per call.
	const agentAssets = createAgentAssets();
	const library = await agentAssets.list().catch(() => []);
	// Asked only when there is something to look at: a model that cannot read images is not nudged to try.
	const sees = library.length ? await modelSeesImages(model, await catalog()) : false;
	// The clips riding this message, by Library name: the prompt says so, because the Library lists them as videos and
	// `view_asset` cannot show a video, and a model told both reasonably answers that it cannot watch it.
	const attachedVideos = new Set((opts?.videos ?? []).map((v) => v.name).filter((n): n is string => !!n));
	const mode = opts?.mode ?? DEFAULT_CHAT_MODE;
	// The tools this request carries: the mode's tiers only (chat-actions.ts). The toolbox gates
	// every call on the same mode, so a tool the request left out still cannot run.
	// render_slide only for a model that takes pictures and a host that can render; asked once per turn.
	const renderer = slideRenderer(grounding);
	// Never waits on a stalled catalog: if it has not answered within 50 ms this turn goes without render_slide.
	const seesPictures = renderer ? sees || (await Promise.race([catalog().then((c) => modelSeesImages(model, c)).catch(() => false), new Promise<boolean>((r) => setTimeout(() => r(false), 50))])) : false;
	const finishNames = FINISHES.filter((f) => f.name !== 'none').map((f) => f.name);
	const offered = chatOfferedTools({ mode, themes: BUILTIN_PALETTES, finishes: finishNames, seesPictures, hasLibrary: library.length > 0 });
	const { staticPrefix, dynamicTail } = agentSystemParts(source, grounding, `${opts?.constrainFacts ? FACT_GUARD : ''}\n\n${modeBrief(mode)}`, assetManifest(library, undefined, sees, attachedVideos));
	const systemContent = [
		{ type: 'text', text: staticPrefix },
		{ type: 'text', text: dynamicTail },
	] as ContentPart[];
	const ground = groundMessages(
		withStudioVoice(
			[{ role: 'system', content: systemContent }, ...history.slice(0, -1), { role: 'user', content: `${last?.content ?? ''}\n\n${deckForTurn(source)}` }],
			'openrouter',
			deckOutputLang(source),
		),
		docs,
		true,
	);
	// This turn's photos ride the last user message as image parts, so every round of the tool loop
	// re-sends them (on a model that takes a cache breakpoint, the one on the tail makes that a read, not a write).
	const photos = opts?.photos ?? [];
	const videos = opts?.videos ?? [];
	ground.messages = withPhotos(ground.messages, photos, videos) as typeof ground.messages;
	// A clip is priced flat (its base64 is skipped by budgetText). Pictures are priced per round, by the model:
	// the agent's 512 px views and the author's 1568 px attachments cost different amounts on every model.
	const attachedTokens = videos.length * VIDEO_TOKENS;
	// Resolved on the first round that holds a picture: an alias id needs the model catalog, and a turn with no picture has no reason to wait for it.
	let pictureCost: Promise<Awaited<ReturnType<typeof resolvePictureTokens>>> | null = null;
	const toolbox = createToolbox({
		source,
		catalog: (grounding?.catalog ?? []) as AgentComponent[],
		frontMatterKeys: FRONT_MATTER_KEYS,
		library: agentLibrary,
		check: withFit(grounding),
		slideWordBudget: agentBudget(grounding).slideWordBudget,
		assets: library.length ? agentAssets : undefined,
		canSee: async () => sees || seesPictures,
		attachedVideos,
		mode,
		themes: [...BUILTIN_PALETTES],
		finishes: finishNames,
		renderSlide: seesPictures ? renderer : undefined,
		// The raw words, not the decorated turn: the toldNote and the compaction prefix name the deck, which the guard reads as a veto.
		lastUserMessage: opts?.userText,
		// Handed in by the panel, so this lazy module imports nothing from the Studio's startup code (the rule above).
		openFeedback: opts?.openFeedback,
	});
	const systemTokens = estTokens(staticPrefix) + estTokens(dynamicTail);
	// The tool definitions ride every round and are billed as input like the rest; the gate and the Stop estimate left them
	// out (about 3K tokens in Review, #3533 S03).
	const schemaTokens = estTokens(JSON.stringify(offered));
	const docTokens = refDocsTokens(docs);
	// Prose per FINISHED round, and the round in flight. Kept apart so a Stop charges an
	// estimate for the aborted round only — earlier rounds already reported their exact cost
	// through onUsage, and estimating over them double-charged (checker).
	const done: string[] = [];
	let streamed = '';
	let roundPrompt = '';
	// The pictures in the round in flight, so a Stop prices them too.
	let roundPictureTokens = 0;
	let roundPictureUsd = 0;
	let genId: string | null = null;
	// A request is in flight: set when a round is sent, cleared when it returns. A Stop
	// prices only an open round — a finished one already reported its exact cost.
	let roundOpen = false;
	// What the round in flight has shown (#3533 S01): `reported` once its usage arrived (its exact cost is then in the ledger),
	// `accepted` once the provider sent its first chunk (a token, a thought, a tool call or a generation id). A round the
	// provider refused (a 429, a 402), or a Stop before that first chunk, is not charged. Measured, not assumed: on OpenRouter a
	// request stopped on its HTTP 200, before any chunk, was not billed, and one stopped on its first chunk was
	// (tools/stop-billing-probe.mjs, run 46071814895, 2026-11-27).
	let roundReported = false;
	let roundAccepted = false;
	let rounds = 0;
	// What the turn's rounds cost, for the reply's usage line and the context meter: each finished round's own `usage` block
	// (the same one that feeds the spend tally), plus, from settleOpenRound, the estimate for a round a Stop or an error ended
	// before it reported (`costEstimated`).
	// `cached` is null until a round reports it: a provider that sends no cache figure has told us nothing, and a 0 would read as
	// "no cache hit" in the usage line and the trace (#3533 S02).
	const used: { cost: number; prompt: number; completion: number; cached: number | null; reasoning: number; rounds: number; estimated?: boolean; costEstimated?: boolean } = { cost: 0, prompt: 0, completion: 0, cached: null, reasoning: 0, rounds: 0 };
	const tally = (u: Parameters<NonNullable<Parameters<MastroModel['complete']>[0]['onUsage']>>[0]) => {
		used.rounds++;
		used.cost += Number(u?.cost) || 0;
		used.prompt = Number(u?.prompt_tokens) || 0;
		used.completion += Number(u?.completion_tokens) || 0;
		used.cached = cachedOf(u);
		used.reasoning += Number(u?.completion_tokens_details?.reasoning_tokens) || 0;
	};
	// The trace "Show work" lists: one entry per model call. A call's thinking and cost are held here until the loop
	// reports the call's commands (onRound), which always follows its `complete` and precedes the next.
	const traceRounds: ChatTrace['rounds'] = [];
	let roundThinking = '';
	let roundUse: { cost: number; prompt: number; completion: number; cached: number | null } = { cost: 0, prompt: 0, completion: 0, cached: null };
	let firstPictureTokens: number | null = null;
	let blockedNote: string | null = null;
	const soFar = () => [...done, streamed].map((t) => t.trim()).filter(Boolean).join('\n\n');
	const complete: AgentComplete = async (msgs, { tools, onToken }) => {
		// The budget gate prices EVERY round, not just the first: a tool round re-sends the
		// whole conversation so far, and a hard-stop cap has to hold across all of them.
		const priced = msgs.slice(1).map(budgetText);
		const convo = priced.map((p) => p.text).join('\n');
		// The author's photos ride the last user message and are re-sent every round; every other picture is a view_asset thumbnail.
		// A model that lists its own image price may charge more than the token figure at the prompt rate; the gap rides as dollars.
		const pictureCount = priced.reduce((n, p) => n + p.images, 0);
		if (pictureCount && !pictureCost) pictureCost = catalog().then((c) => resolvePictureTokens(model, c));
		const { tokens: pictureTokens, usd: pictureUsd } = pictureCount && pictureCost ? priceRound(await pictureCost, model.openRouterModelPrice?.() ?? null, pictureCount, photos.length) : { tokens: 0, usd: 0 };
		roundPictureTokens = pictureTokens;
		roundPictureUsd = pictureUsd;
		firstPictureTokens ??= pictureTokens;
		roundThinking = '';
		roundUse = { cost: 0, prompt: 0, completion: 0, cached: null };
		if (streamed.trim()) done.push(streamed);
		streamed = '';
		genId = null;
		roundReported = false;
		roundAccepted = false;
		roundPrompt = convo;
		const blk = await cloudBudgetBlock(model, convo, systemTokens + schemaTokens + docTokens + pictureTokens + attachedTokens, CHAT_MAX_TOKENS, pictureUsd);
		if (blk) {
			blockedNote = blk;
			const e = new Error(blk);
			e.name = 'BudgetBlock';
			throw e;
		}
		let calls: ToolCall[] = [];
		let finish: string | null = null;
		roundOpen = true;
		// Every round opens by saying so. The panel clears the last tool's label when prose
		// arrives, so without this the gap between "tool finished" and "first token of the next
		// round" — the longest silent stretch of an edit turn — showed nothing at all.
		opts?.onActivity?.(THINKING);
		const text = await model.complete({
			messages: msgs as { role: string; content: MsgContent }[],
			plugins: ground.plugins,
			fallback: '',
			cacheTtl: '1h',
			cacheTail: true,
			maxTokens: CHAT_MAX_TOKENS,
			tools: offered,
			toolChoice: tools ? 'auto' : 'none',
			onToolCalls: (c) => {
				roundAccepted = true;
				calls = c;
			},
			// A call's name lands long before its arguments do (a whole slide streams inside
			// `edit_slides` with no prose), so say what is being drafted while it arrives.
			onToolStart: (name: string) => {
				roundAccepted = true;
				opts?.onActivity?.(TOOL_DRAFTING[name] ?? TOOL_ACTIVITY[name] ?? THINKING);
			},
			onToken: (t: string) => {
				roundAccepted = true;
				streamed += t;
				onToken(t);
			},
			onGenerationId: (id) => {
				roundAccepted = true;
				genId = id;
			},
			onFinishReason: (r) => {
				finish = r;
			},
			signal: opts?.signal,
			onReasoning: (t: string) => {
				roundAccepted = true;
				// Kept to a bit more than the trace saves; a model that thinks for pages should not grow memory with it.
				if (roundThinking.length < 6000) roundThinking += t;
				opts?.onReasoning?.(t);
			},
			onUsage: (u) => {
				roundReported = true;
				roundAccepted = true;
				recordSpend(u?.cost ?? 0, u?.total_tokens ?? (u?.prompt_tokens || 0) + (u?.completion_tokens || 0), turnDeck);
				tally(u);
				roundUse = { cost: Number(u?.cost) || 0, prompt: Number(u?.prompt_tokens) || 0, completion: Number(u?.completion_tokens) || 0, cached: cachedOf(u) };
			},
		});
		// A Stop that lands between two chunks ends the stream with a normal return and, usually, no usage block: the round was
		// billed for what it streamed, so it is settled like any other stopped round rather than read as a finished, free one.
		if (opts?.signal?.aborted && !roundReported) {
			const e = new Error('aborted');
			e.name = 'AbortError';
			throw e;
		}
		roundOpen = false;
		rounds++;
		return { text, toolCalls: calls.filter((c) => c?.function?.name), truncated: finish === 'length' };
	};
	/**
	 * Settle the round in flight when the turn ends on a Stop or an error, once (#3533 S01):
	 * - it reported its usage before failing: its exact cost is already in the ledger and the tally, so it is listed in the
	 *   trace at that figure and charged nothing more;
	 * - the provider never accepted it (refused before streaming, or stopped before it was sent): nothing was billed;
	 * - it was accepted and never reported: a missing report is not a free round, so it is charged as an ESTIMATE in the
	 *   ledger, the usage line and the trace, each marked estimated. The estimate prices the prompt and the tool definitions
	 *   at the full input rate plus the prose seen. That is usually above the billed figure, because most of a round's input is
	 *   a cheap cache read, but it is not a bound: it counts tokens as text ÷ 4, and OpenRouter counts this prompt at about
	 *   1.45 times that (AGENT_TOKEN_SCALE). The generation
	 *   id, when one arrived, later corrects the ledger to the exact figure.
	 */
	const settleOpenRound = (): void => {
		if (!roundOpen) return;
		roundOpen = false;
		const thought = roundThinking.trim() ? { reasoning: roundThinking } : {};
		const prose = streamed.trim() ? { text: streamed } : {};
		if (roundReported) {
			traceRounds.push({ ...thought, ...prose, calls: [], ...roundUse });
			return;
		}
		if (!roundAccepted) return;
		const out = Math.ceil(streamed.length / 4);
		const inTokens = estTokens(roundPrompt) + docTokens + systemTokens + schemaTokens + roundPictureTokens + attachedTokens;
		const est = estimateUsd(roundPrompt, model.openRouterModelPrice?.() ?? null, out, docTokens + systemTokens + schemaTokens + roundPictureTokens + attachedTokens, roundPictureUsd) ?? 0;
		if (est) recordSpend(est, out, turnDeck);
		used.rounds++;
		used.cost += est;
		used.prompt = inTokens;
		used.completion += out;
		used.cached = null;
		used.estimated = true;
		used.costEstimated = true;
		traceRounds.push({ ...thought, ...prose, calls: [], cost: est, prompt: inTokens, completion: out, cached: null, estimated: true });
		if (genId && model.openRouterGenerationCost) {
			void model
				.openRouterGenerationCost(genId)
				.then((exact) => {
					if (exact == null || !Number.isFinite(exact)) return;
					adjustSpend(exact - est, turnDeck);
					try {
						globalThis.dispatchEvent?.(new Event('lattice-spend-changed'));
					} catch {
						/* no window */
					}
				})
				.catch(() => {});
		}
	};
	let reply = '';
	const notes: string[] = [];
	// Whether the turn ran to its own end: not stopped, not blocked, not cut off, not capped. Auto
	// applies only a turn that did (chat-actions.ts `autoHold`).
	let finished = false;
	try {
		const turn = await runAgentLoop({
			complete,
			messages: ground.messages as unknown as Parameters<typeof runAgentLoop>[0]['messages'],
			toolbox,
			onToken: opts?.onToken,
			onTool: (name) => opts?.onActivity?.(TOOL_ACTIVITY[name] ?? name),
			onRound: (r) => {
				traceRounds.push({ ...(roundThinking.trim() ? { reasoning: roundThinking } : {}), ...(r.text.trim() ? { text: r.text } : {}), calls: r.calls, ...roundUse });
			},
			signal: opts?.signal,
		});
		reply = turn.reply;
		if (turn.truncated) notes.push(TRUNCATION_NOTE);
		if (turn.hitRoundCap) notes.push('I hit this turn’s limit on tool calls before finishing — ask me to continue.');
		finished = !turn.truncated && !turn.hitRoundCap;
		// A turn that ended on a clean edit never showed the model the warnings, so the author
		// gets them here rather than not at all.
		const warn = turn.endedOnEdit ? (toolbox.verdict?.warnings ?? []) : [];
		if (warn.length) notes.push(checkerNote(warn));
	} catch (e) {
		const name = (e as { name?: string })?.name;
		if (name === 'BudgetBlock') {
			// Blocked before anything was spent: say so the way the one-shot path does.
			if (!rounds) return { status: 'blocked', reply: blockedNote ?? 'Budget cap reached.' };
			reply = soFar();
			notes.push(blockedNote ?? 'Budget cap reached.');
		} else if (name === 'AbortError') {
			// Stop keeps what streamed AND what was staged — the author can still review it.
			// Same estimate-then-reconcile as the one-shot path (the usage chunk never came).
			reply = soFar();
			// Priced whenever the provider had accepted the round, not only when prose streamed: a round
			// that streams only a tool call (a whole slide in `edit_slides`) streams no prose, and was
			// recorded as $0 with the exact-cost lookup skipped (checker). A Stop before it was sent costs
			// nothing. The generation id, when it arrived, replaces the estimate with the exact figure.
			settleOpenRound();
		} else if (!rounds) {
			// A first round that streamed and then dropped was billed too; the turn still ends blocked.
			settleOpenRound();
			// Nothing answered. Fall back to the one-shot chat ONLY when the model refused the
			// tools themselves; any other failure (a bad key, no credits, a dead model, the
			// network) would fail the one-shot the same way, and that path reports every failure
			// as an empty reply. Say what happened instead.
			const msg = String((e as { message?: string })?.message ?? e ?? '');
			if (isToolRefusal(msg)) return null;
			return { status: 'blocked', reply: describeModelError(msg, model.activeProvider?.()) };
		}
		else {
			// A failure after a finished round. A status from OpenRouter (a 429 between rounds
			// is the likeliest) gets its own cause and remedy; anything else is a dropped
			// connection, with the error's own words when it was not the network.
			reply = soFar();
			// The round in flight when the connection failed: listed at its reported cost, estimated if it was accepted and never
			// reported, nothing if the provider refused it (#3533 S01).
			settleOpenRound();
			const msg = String((e as { message?: string })?.message ?? e ?? '');
			if (MODEL_ERROR.test(msg)) notes.push(`This turn stopped partway. ${describeModelError(msg)}`);
			else if (!msg || /fetch|network|load failed/i.test(msg)) notes.push('The model connection dropped partway through this turn.');
			else notes.push(`This turn stopped partway with an error: ${msg.slice(0, 140)}`);
		}
	}
	const result = finalizeAgent(source, reply, toolbox.proposal(), toolbox.activity, notes, toolbox.action);
	if (result.status !== 'ok') return result;
	// `clean`: the turn finished AND its last edit left the draft with no checker errors.
	const tagged: ChatResult = { ...result, via: 'agent', clean: finished && (!toolbox.verdict || toolbox.settled()) };
	if (!used.rounds) return tagged;
	const modelId = model.openRouterModel?.() ?? '';
	// The catalog is already loaded by now on a normal turn; a miss (an alias id, a slow fetch) leaves the window unknown.
	const window = (await catalog().catch(() => []) as { id: string; contextLength?: number | null }[]).find((m) => m.id === modelId)?.contextLength ?? null;
	const lastUser = history[history.length - 1];
	const sent = {
		primer: estTokens(staticPrefix),
		deck: estTokens(dynamicTail) + estTokens(deckForTurn(source)),
		history: history.slice(0, -1).reduce((n, m) => n + estTokens(String(m.content ?? '')), 0) + estTokens(String(lastUser?.content ?? '')),
		tools: estTokens(JSON.stringify(offered)),
		docs: docTokens,
		photos: attachedTokens + (firstPictureTokens ?? 0),
	};
	return { ...tagged, usage: { ...used, window, model: modelId }, ...(traceRounds.length ? { trace: boundTrace({ rounds: traceRounds, sent }) } : {}) };
}

/** The checker's warnings on a draft the turn ended on: no errors, but worth a look. Said to
 *  the author in their words — "the checker" and "warning" are this module's vocabulary, not theirs. */
export function checkerNote(warnings: string[]): string {
	const shown = warnings.slice(0, 3).map((w) => w.replace(/\s+/g, ' ').trim().slice(0, 120));
	const more = warnings.length - shown.length;
	return `Worth a look before you apply this: ${shown.join('; ')}${more ? `; and ${more} more in the Coach` : ''}.`;
}

/** The host's check plus fit from a real render of the draft (draft-fit.ts). The render path
 *  is imported HERE, from the lazy agent, and never from the shell: an `import()` in
 *  StudioShell lists every chunk the export renderer needs in the shell's preload map, which
 *  cost +361 B of startup JavaScript once main's plugin split (#2525) added chunks to it. */
/** One slide of a draft as a picture, rendered the way export does (draft-fit.ts). Lazy like the fit
 *  check: the render path loads only when the model asks to look. Undefined without render inputs. */
function slideRenderer(grounding?: ChatGrounding): ((draft: string, slide: number) => Promise<{ url: string | null; sections: number } | null>) | undefined {
	const fr = grounding?.fitRender;
	if (!fr) return undefined;
	return (draft, slide) => import('./draft-fit').then((m) => m.renderDraftSlide(fr.options, draft, fr.palette, fr.mode, slide, fr.extra, fr.extraCss)).catch(() => null);
}

function withFit(grounding?: ChatGrounding): ((source: string, fitScope?: FitScope) => Promise<DeckCheck>) | undefined {
	const check = grounding?.check;
	const fr = grounding?.fitRender;
	if (!check) return undefined;
	if (!fr) return check;
	return async (source, fitScope) => {
		const [base, fit] = await Promise.all([
			check(source),
			import('./draft-fit').then((m) => m.measureDraftFit(fr.options, source, fr.palette, fr.mode, fr.extra, fr.extraCss, fitScope)).catch(() => undefined),
		]);
		return fit ? { ...base, fit } : base;
	};
}

/**
 * What an agent turn costs, for the "≈ $/turn" readout: a QUESTION and an EDIT, because the
 * two differ by half and one figure cannot honestly stand for both. The shape is measured
 * (decision note §7, the matched benchmark, Sonnet 5.5 on OpenRouter, 2026-10-05):
 *
 * - a question is one call that writes ~1,000 tokens;
 * - an edit is two calls: a short one that asks for the layout (~80 tokens out), then one
 *   that re-reads the whole prompt from cache, writes ~2,500 tokens of layout docs to it,
 *   and writes the slide and its summary (~700 tokens out).
 *
 * `estTokens` (4 characters a token) counts this prompt ~1.45x low against OpenRouter's own
 * count (10.2K cached tokens against 7.1K estimated for the prefix and tools), so the input
 * side carries that factor. Priced this way the bench deck reads question ≈ $0.014 and edit ≈
 * $0.020 warm, against $0.015 and $0.021 measured, and a cold first question ≈ $0.052 against
 * $0.049 measured (§7: the one-time write of the prefix). It replaced a single figure priced at the
 * 4,096-token output CEILING, which is the budget gate's worst case and quoted every turn at
 * ~3x a question's real cost. The ceiling stays in the gate; this is the typical turn.
 */
export function agentTurnUsd(price: ORPrice | null, grounding: ChatGrounding | undefined, primed: boolean, source: string, extraTokens = 0, libraryCount = 0, explicitCache = true): { question: number; edit: number } | null {
	if (!price || price.promptPerM == null || price.completionPerM == null) return null;
	const inUsd = price.promptPerM / 1e6;
	const outUsd = price.completionPerM / 1e6;
	const { staticPrefix, dynamicTail } = agentSystemParts(source, grounding);
	// The tool schemas lead every request, so they sit in the cached prefix with the system core.
	// With a Library the three asset tools join them (they are sent only then), and the list rides in the tail.
	const stat = (estTokens(staticPrefix) + estTokens(JSON.stringify(chatOfferedTools({ mode: 'review', themes: BUILTIN_PALETTES, finishes: FINISHES.filter((f) => f.name !== 'none').map((f) => f.name), seesPictures: true, hasLibrary: libraryCount > 0 })))) * AGENT_TOKEN_SCALE;
	// The turn carries the deck whole, or past INLINE_DECK_CHARS an outline (deckForTurn).
	const rest = (estTokens(dynamicTail) + estTokens(deckForTurn(source)) + extraTokens + libraryPromptTokens(libraryCount)) * AGENT_TOKEN_SCALE;
	// Round one: the static prefix at the cache-read rate once a turn has written it, and
	// at the 1-hour write rate (2x) on the turn that writes it; the rest is written to the
	// 5-minute cache for the next round (1.25x).
	// The 2x / 1.25x writes and the 0.1x read belong to a request that carries explicit cache breakpoints (Anthropic, with the
	// Workspace switch on). Without them nothing is written at a premium and no discount is promised: a vendor that caches on its
	// own (Google) may bill less than this, so the readout is an upper bound there, never an under-quote.
	const [readRate, write1h, write5m] = explicitCache ? [CACHE_READ_RATE, CACHE_WRITE_1H_RATE, CACHE_WRITE_RATE] : [1, 1, 1];
	const firstIn = stat * (primed ? readRate : write1h) + rest * write5m;
	const question = firstIn * inUsd + AGENT_TURN.questionOut * outUsd;
	const second = ((stat + rest) * readRate + AGENT_TURN.editDocTokens * write5m) * inUsd + AGENT_TURN.editOut * outUsd;
	const edit = firstIn * inUsd + AGENT_TURN.editFirstOut * outUsd + second;
	return { question, edit };
}
const AGENT_TURN = { questionOut: 1000, editFirstOut: 80, editDocTokens: 2500, editOut: 700 };
/** OpenRouter's token count over `estTokens` for the agent's prompt (see agentTurnUsd). */
const AGENT_TOKEN_SCALE = 1.45;
/** A 5-minute cache write, as a fraction of base input; the chat's prefix is a 1-hour one. */
const CACHE_WRITE_RATE = 1.25;
const CACHE_WRITE_1H_RATE = 2;
/** What a cached prompt-prefix read costs, as a fraction of base input (mastro.ts). */
const CACHE_READ_RATE = 0.1;

// The status labels come from each tool's use-case manifest (chat.activity / chat.drafting).
export { TOOL_ACTIVITY, TOOL_DRAFTING } from './chat-tools.generated';

import { TOOL_ACTIVITY, TOOL_DRAFTING } from './chat-tools.generated';

/** Fold an agent turn into the ChatResult the panel already renders: the prose, and the
 *  staged draft as one review card of per-slide edits against the ORIGINAL deck. */
export function finalizeAgent(source: string, reply: string, raw: AgentRawEdit[], activity: string[], notes: string[] = [], action: ChatAction | null = null): ChatResult {
	const r = finalizeEdits(source, reply, raw, activity, notes);
	return action && r.status === 'ok' ? { ...r, reply: r.reply === 'No reply came back — try again.' ? `A new deck, ${JSON.stringify(action.title)}, is ready for you to confirm.` : r.reply, action } : r;
}

function finalizeEdits(source: string, reply: string, raw: AgentRawEdit[], activity: string[], notes: string[]): ChatResult {
	const withNotes = (body: string) => [body, ...notes].filter(Boolean).join('\n\n');
	if (!raw.length) return { status: 'ok', reply: withNotes(reply) || 'No reply came back — try again.', proposed: null, activity };
	const run = applyEditsChecked(source, raw);
	if (!run.applied) return { status: 'ok', reply: withNotes([reply, ...run.refusals].filter(Boolean).join('\n\n')) || 'Nothing in that turn could be applied.', proposed: null, activity };
	const edits: ProposedEdit[] = raw.map((e) => ({ ...describeEdit(source, e), slide: e.slide, action: e.action, raw: e }));
	return {
		status: 'ok',
		reply: withNotes([reply || `Proposed ${edits.length} edit${edits.length > 1 ? 's' : ''} — review and apply below.`, ...run.refusals].filter(Boolean).join('\n\n')),
		proposed: { edits, count: edits.length, source: run.source },
		activity,
	};
}

/** True when a failed request was refused for carrying tools — the one case the one-shot
 *  chat can still serve. OpenRouter answers 404 "No endpoints found that support tool use",
 *  or names a tool parameter it cannot route. */
export function isToolRefusal(message: string): boolean {
	// The status is anchored to the transport's prefix, and the refusal named by its own
	// words: a context-length 400 mentions "tool input" in its token breakdown, and matching
	// a bare "tool" sent it down the one-shot path, which overflowed too and said nothing.
	if (!/^(?:OpenRouter|OpenAI|Anthropic|Gemini) error (400|404)\b/.test(message)) return false;
	if (/context length|maximum context|too many tokens/i.test(message)) return false;
	// OpenAI's reasoning models refuse function tools on /chat/completions outright: "Function tools
	// with reasoning_effort are not supported for gpt-6.1-terra" (live check, 2026-11-08).
	return /support tool|tool use|tool_choice|tool calling|requested parameters|function tools?\b[^.]*not supported/i.test(message);
}

// `describeModelError` moved to `./model-error` so the theme and component faculties in
// `mastro.ts` (eager) can share it without pulling this lazy-only module in.
export { describeModelError };
