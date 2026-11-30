import { AudioLines, Play, Square } from 'lucide-react';
import * as React from 'react';
import { PanelEmpty } from '@/components/ui/panel';
import { cn } from '@/lib/utils';
import type { ClipRow } from '@/playground/narration-store.js';
import { DeleteBtn } from './delete-btn';
import { formatBytes } from './reference-doc';

// The Library's Audio kind, under Media (design §7; followups.d/3581-p2, retired by vault slice 2b). Every narration clip
// this device keeps: the sentences read-aloud and the webpage export spoke, saved so a deck is never voiced or billed
// twice. Manage-only, like a photo: play one, delete one. Deleting a clip only means that sentence is spoken afresh the
// next time.
//
// Only on the Audio kind, never in "All" or "All media" (which count the clips): a full cache holds about 2,000
// sentences, and they would bury every photo, as the shipped motions would bury a person's own on "All".

/** How many rows render before "Show more": a full cache is thousands of sentences. */
export const AUDIO_PAGE = 100;

/** A cache key, `rung|model·voice|speed|sentence`, as a person reads it. The sentence may itself hold `|`. */
export function describeClip(key: string): { sentence: string; voice: string } {
	const parts = key.split('|');
	if (parts.length < 4) return { sentence: key, voice: '' };
	const speed = Number(parts[2]);
	const voice = parts[1].trim();
	return { sentence: parts.slice(3).join('|').trim(), voice: Number.isFinite(speed) && speed !== 1 ? `${voice} · ${speed}×` : voice };
}

/** Matches the search box against what a person reads: the sentence and the voice. */
export const clipMatches = (c: ClipRow, q: string) => {
	if (!q) return true;
	const d = describeClip(c.key);
	return d.sentence.toLowerCase().includes(q) || d.voice.toLowerCase().includes(q);
};

type Props = {
	clips: ClipRow[];
	query: string;
	confirmLabel?: string;
	/** Load a clip's bytes (narration-store `getClip`). Null when it is gone. */
	load: (key: string) => Promise<{ type: string; arrayBuffer(): Promise<ArrayBuffer> } | null>;
	onDelete: (key: string) => void;
};

export function AudioShelf({ clips, query, confirmLabel, load, onDelete }: Props) {
	const [shown, setShown] = React.useState(AUDIO_PAGE);
	const [armed, setArmed] = React.useState<string | null>(null);
	const [playing, setPlaying] = React.useState<string | null>(null);
	const [missing, setMissing] = React.useState<string | null>(null);
	const audio = React.useRef<HTMLAudioElement | null>(null);
	const url = React.useRef<string | null>(null);

	const stop = React.useCallback(() => {
		audio.current?.pause();
		if (url.current) URL.revokeObjectURL(url.current);
		url.current = null;
		setPlaying(null);
	}, []);
	React.useEffect(() => stop, [stop]);

	const play = async (key: string) => {
		stop();
		setMissing(null);
		const clip = await load(key);
		if (!clip) {
			setMissing(key);
			return;
		}
		const blob = new Blob([await clip.arrayBuffer()], { type: clip.type });
		const el = audio.current ?? new Audio();
		audio.current = el;
		url.current = URL.createObjectURL(blob);
		el.src = url.current;
		el.onended = stop;
		setPlaying(key);
		await el.play().catch(stop);
	};

	const q = query.trim().toLowerCase();
	const matched = clips.filter((c) => clipMatches(c, q));
	if (!matched.length) {
		return (
			<div className="grid place-items-center py-10" data-library-audio-empty>
				<PanelEmpty icon={<AudioLines />} title={q ? 'No narration matches' : 'No narration yet'}>
					{q ? 'Try a different search.' : 'Each sentence read aloud in Present is kept here, so a deck is never voiced or paid for twice.'}
				</PanelEmpty>
			</div>
		);
	}
	const total = matched.reduce((n, c) => n + c.size, 0);
	return (
		<div className="grid gap-2" data-library-audio>
			<p className="px-0.5 text-[11px] leading-snug text-muted-foreground">
				{matched.length} spoken {matched.length === 1 ? 'sentence' : 'sentences'} · {formatBytes(total)}. Deleting one only means it is spoken afresh next time.
			</p>
			{matched.slice(0, shown).map((c) => {
				const d = describeClip(c.key);
				const on = playing === c.key;
				const k = `audio:${c.key}`;
				return (
					<div key={c.key} data-library-clip className="flex items-center gap-2.5 rounded-xl border border-border bg-card p-2.5">
						<button
							type="button"
							onClick={() => (on ? stop() : void play(c.key))}
							aria-label={on ? `Stop: ${d.sentence}` : `Play: ${d.sentence}`}
							aria-pressed={on}
							className={cn('grid size-8 shrink-0 place-items-center rounded-full border transition-colors', on ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-border bg-[var(--accent-soft)] text-[var(--accent)] hover:border-[var(--accent)]')}
						>
							{on ? <Square className="size-3 fill-current" /> : <Play className="size-3.5 fill-current" />}
						</button>
						<div className="min-w-0 flex-1">
							<p className="line-clamp-2 text-[12.5px] leading-snug text-[var(--text-heading)]">{d.sentence}</p>
							<div className="mt-0.5 truncate font-mono text-[10.5px] text-muted-foreground">
								{[d.voice, formatBytes(c.size)].filter(Boolean).join(' · ')}
							</div>
							{missing === c.key && <p className="mt-0.5 text-[11px] text-destructive">This clip is gone from this device. It is spoken afresh next time.</p>}
						</div>
						<DeleteBtn
							labelClass={confirmLabel}
							armed={armed === k}
							onArm={() => setArmed(k)}
							onCancel={() => setArmed(null)}
							onConfirm={() => {
								setArmed(null);
								if (on) stop();
								onDelete(c.key);
							}}
							label={d.sentence}
						/>
					</div>
				);
			})}
			{matched.length > shown && (
				<button type="button" onClick={() => setShown((n) => n + AUDIO_PAGE)} className="justify-self-center rounded-full border border-border bg-card px-3 py-1 text-[11.5px] font-semibold text-[var(--accent)] hover:border-[var(--accent)]">
					Show {Math.min(AUDIO_PAGE, matched.length - shown)} more of {matched.length - shown}
				</button>
			)}
		</div>
	);
}
