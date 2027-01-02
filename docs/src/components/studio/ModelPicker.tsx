import { ChevronDown } from 'lucide-react';
import * as React from 'react';
import {
	emptyMessage,
	filterModels,
	groupByVendor,
	metaLabel,
	OR_VIEWS,
	rowTitle,
	shortName,
} from '@/components/studio/ai/or-catalog.js';
import { focusSearch } from '@/components/ui/focus-return';
import { modelDisplayName } from '@/lib/model-name';
import { notify } from '@/lib/notify';
import { CURATED, curate } from '@/lib/provider-registry.js';
import { cn } from '@/lib/utils';
import { KEY_PROVIDER_INFO } from './key-providers';
import { type CloudProvider, listStudioModels, type MastroStatus, type ORModel, setStudioModel } from './mastro';

// A React port of the Drawing Board's model accordion (drawing-board-settings.js), reusing the
// SAME curated lists + helpers from the shared catalog (or-catalog.js) so the surfaces can't
// drift (HARD RULE #1/#15).
/** The catalog, the lens, the search and the selection — one hook so the Workspace accordion and
 *  the chat's header chip are the SAME picker rather than two that drift (HARD RULE #15). */
export function useModelCatalog(
	status: MastroStatus,
	opts: {
		onPicked?: (m: ORModel) => void;
		enabled?: boolean;
		/** What picking does. Left out, it sets the chat's model; the image model passes its own setter. */
		select?: (m: ORModel) => Promise<void> | void;
		/** The picked id when it is not the chat's model. */
		currentId?: string | null;
		/** List only models that can read pictures. */
		visionOnly?: boolean;
		/** What the confirmation calls the thing picked. */
		label?: string;
		/** The route to list, when it is not the chat's (the image reader's own route). */
		provider?: CloudProvider;
		/** Load that route's list. Required with `provider`. */
		load?: () => Promise<ORModel[]>;
	} = {},
) {
	const [models, setModels] = React.useState<ORModel[] | null>(null);
	// Both open on the curated lens: OpenRouter's Featured, a direct provider's Recommended (the
	// registry's families). The whole live list is one tap (All) or one search away, so the author
	// sees a short, clear list first and is never swamped (owner, 2026-11-08).
	const [view, setView] = React.useState<string>('featured');
	const [query, setQuery] = React.useState('');
	const wanted = opts.currentId !== undefined ? opts.currentId : status.modelId;
	// Each picker's radios are their own group: two lists sharing a name make the browser treat them as one, so an arrow key in one
	// moved the check (and fired the pick) in the other.
	const groupName = React.useId();
	const [selectedId, setSelectedId] = React.useState<string | null>(wanted);

	// A different provider has a different list: drop the loaded one so the effect below fetches
	// the new provider's (lifecycle note §7 step 2).
	const provider = opts.provider ?? status.provider ?? 'openrouter';
	const ready = opts.load ? true : status.openRouterReady;
	const loadRef = React.useRef(opts.load);
	loadRef.current = opts.load;
	const shownFor = React.useRef(provider);
	React.useEffect(() => {
		if (shownFor.current === provider) return;
		shownFor.current = provider;
		setModels(null);
		setView('featured');
	}, [provider]);

	// Load the catalog once, only when OpenRouter is connected (no fetch on the
	// floor/on-device tiers — keeps tests and offline use network-free).
	React.useEffect(() => {
		let live = true;
		if (ready && !models && opts.enabled !== false) {
			const forProvider = provider;
			(loadRef.current ?? listStudioModels)().then((l) => {
				// A list that answers after the provider changed belongs to the old provider.
				if (live && shownFor.current === forProvider) setModels(l);
			});
		}
		return () => {
			live = false;
		};
	}, [ready, models, opts.enabled, provider]);

	// Reflect an external model change (e.g. another surface) in the summary.
	React.useEffect(() => {
		setSelectedId(wanted);
	}, [wanted]);

	const current = React.useMemo(() => (models && selectedId ? models.find((m) => m.id === selectedId) : null) ?? null, [models, selectedId]);
	const groups = React.useMemo(() => {
		// A model whose catalog does not say whether it reads images is listed: it is tried, never refused on a guess.
		const usable = (models ?? []).filter((m) => !opts.visionOnly || m.vision !== false);
		if (provider === 'openrouter') return groupByVendor(filterModels(usable, view, query));
		// A direct provider's ids are bare (`gemini-3.8-flash`, no `vendor/`), so grouping by vendor made
		// every model its own heading. Recommended = the newest model of each registry family; All adds
		// every other live model. A search always looks through all of them. The selected model stays
		// in view even when it is not a recommended one.
		const ordered = curate(filterModels(usable, 'all', query), CURATED.chat[provider as keyof typeof CURATED.chat], { perFamily: 1 });
		const recommended = ordered.filter((m) => m.curated);
		const rest = ordered.filter((m) => !m.curated);
		const label = KEY_PROVIDER_INFO[provider].label;
		if (view === 'featured' && !query.trim() && recommended.length) {
			const chosen = rest.filter((m) => m.id === selectedId);
			return [{ vendor: 'Recommended', models: recommended }, ...(chosen.length ? [{ vendor: 'Selected', models: chosen }] : [])];
		}
		return [
			{ vendor: 'Recommended', models: recommended },
			{ vendor: `All ${label} models`, models: rest },
		].filter((g) => g.models.length);
	}, [models, view, query, opts.visionOnly, provider, selectedId]);

	const pick = async (m: ORModel) => {
		setSelectedId(m.id);
		await (opts.select ? opts.select(m) : setStudioModel(m.id));
		opts.onPicked?.(m);
		notify(`${opts.label ?? 'Model'} set to ${shortName(m)}.`);
	};
	return { models, view, setView, query, setQuery, selectedId, current, groups, pick, groupName, provider };
}

/** A direct provider's two lenses: the registry's recommended families, or everything its key lists. */
const DIRECT_VIEWS: [string, string][] = [
	['featured', 'Recommended'],
	['all', 'All'],
];

/** Search, the Featured/Value/Free/All lens, and the vendor-grouped priced list. */
export function ModelList({ catalog, searchRef, maxHeight = 280 }: { catalog: ReturnType<typeof useModelCatalog>; searchRef?: React.Ref<HTMLInputElement>; maxHeight?: number }) {
	const { models, view, setView, query, setQuery, selectedId, groups, pick, groupName, provider } = catalog;
	const direct = provider !== 'openrouter';
	const providerLabel = KEY_PROVIDER_INFO[provider].label;
	return (
		<>
			<input
				ref={searchRef}
				type="search"
				value={query}
				onChange={(e) => setQuery(e.target.value)}
				placeholder={direct ? `Search your ${providerLabel} models…` : 'Search 500+ models…'}
				aria-label={`Search ${providerLabel} models`}
				className="w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground outline-none focus:border-[var(--accent)]"
			/>
			<div className="mt-2 flex gap-1 rounded-lg border border-border p-0.5" role="tablist" aria-label="Model lens">
				{(direct ? DIRECT_VIEWS : OR_VIEWS).map(([key, label]) => (
					<button
						type="button"
						key={key}
						role="tab"
						aria-selected={view === key}
						onClick={() => setView(key)}
						className={cn('flex-1 rounded-md px-2 py-1.5 text-[12.5px] font-semibold', view === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-[var(--text-heading)]')}
					>
						{label}
					</button>
				))}
			</div>

			<div className="mt-2 overflow-y-auto" style={{ maxHeight }}>
				{models === null ? (
					<p className="px-1 py-3 text-[12.5px] text-muted-foreground">Loading models…</p>
				) : groups.length === 0 ? (
					<p className="px-1 py-3 text-[12.5px] text-muted-foreground">{emptyMessage(view)}</p>
				) : (
					groups.map(({ vendor, models: rows }) => (
						<div key={vendor}>
							<div className="px-1 pb-1 pt-2 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">{vendor}</div>
							{rows.map((m: ORModel) => {
								const sel = m.id === selectedId;
								return (
									<label key={m.id} title={rowTitle(m) || undefined} className={cn('flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-2', sel ? 'bg-[var(--accent-soft)]' : 'hover:bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]')}>
										<input type="radio" name={groupName} value={m.id} checked={sel} onChange={() => pick(m)} className="mt-1 size-3.5 shrink-0 accent-[var(--accent)]" />
										<span className="min-w-0 flex-1">
											<span className="flex items-center gap-1.5">
												<span className="truncate text-[13px] font-semibold text-[var(--text-heading)]">{shortName(m)}</span>
												{m.vision && <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1 py-px font-mono text-[9px] font-bold uppercase tracking-wider text-[var(--accent)]">vision</span>}
											</span>
											<span className="block truncate font-mono text-[11px] text-muted-foreground">{metaLabel(m)}</span>
										</span>
									</label>
								);
							})}
						</div>
					))
				)}
			</div>
		</>
	);
}

// The OpenRouter model picker — the Workspace accordion. Collapsed: the active model + its
// meta line. Expanded: the shared ModelList. Only the model PROPOSES nothing here — this
// just selects which OpenRouter model Mastro calls.
export function ModelPicker({ status }: { status: MastroStatus }) {
	const [open, setOpen] = React.useState(false);
	const searchRef = React.useRef<HTMLInputElement>(null);
	const catalog = useModelCatalog(status, { onPicked: () => setOpen(false) });
	const { current, selectedId } = catalog;
	const summaryName = modelDisplayName({ id: current?.id ?? selectedId, name: current?.name });
	const summaryMeta = current ? metaLabel(current) : '';
	const provider = status.provider ?? 'openrouter';
	const label = KEY_PROVIDER_INFO[provider].label;

	return (
		<div>
			<div className="mb-2 font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label} model</div>
			<div className={cn('rounded-xl border', open ? 'border-[var(--accent)]' : 'border-border')}>
				<button
					type="button"
					aria-expanded={open}
					onClick={() => {
						const next = !open;
						setOpen(next);
						if (next) requestAnimationFrame(() => focusSearch(searchRef.current));
					}}
					className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
				>
					<span className="min-w-0 flex-1">
						<span className="block truncate text-[14px] font-bold text-[var(--text-heading)]">{summaryName}</span>
						{summaryMeta && <span className="block truncate font-mono text-[11px] text-muted-foreground">{summaryMeta}</span>}
					</span>
					<ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform ease-in-out', open && 'rotate-180')} />
				</button>

				{open && (
					<div className="border-t border-border p-2.5">
						<ModelList catalog={catalog} searchRef={searchRef} />
					</div>
				)}
			</div>
			{/* Version-NEUTRAL on purpose: the default is the `~anthropic/claude-sonnet-latest`
			    alias, which OpenRouter resolves to whatever the current Sonnet is. Naming a
			    version here ("Sonnet 4") goes stale the moment that alias moves — and this line
			    is the only place an author is ever told what they're spending on. */}
			<p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
				{provider === 'openrouter' ? 'Defaults to the latest Claude Sonnet.' : `The models your ${label} key can use. Until you pick one, the newest mid-priced model is used.`} Switch any time — Mastro uses the selected model for every edit and chat.
			</p>
		</div>
	);
}
