import * as React from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';

/**
 * "Attach the error log" in the feedback popup (FeedbackSheet.tsx): the checkbox, and once ticked, the whole log as it
 * will go, for the person to read first. Lazy, because only the Studio passes a log.
 */
export function FeedbackAttachLog({
	attach,
	onAttach,
	log,
	failed,
	fits,
	onFitted,
}: {
	attach: boolean;
	onAttach: (v: boolean) => void;
	log: string | null;
	failed: boolean;
	/** Whether the issue still fits GitHub's link limit with this much of the log. */
	fits: (log: string) => boolean;
	/** The log as it goes (cut to fit), or null when none can go. */
	onFitted: (log: string | null) => void;
}) {
	const fitted = React.useMemo(() => (log === null ? null : fitLog(log, fits)), [log, fits]);
	React.useEffect(() => onFitted(fitted), [fitted, onFitted]);
	const shown = failed ? LOG_UNREADABLE : log === null ? 'Reading the error log…' : (fitted ?? LOG_TOO_LONG);
	return (
		<section className="space-y-1.5">
			<div className="flex items-center gap-2">
				<Checkbox id="feedback-attach-log" checked={attach} onCheckedChange={(v) => onAttach(v === true)} />
				<label htmlFor="feedback-attach-log" className="text-[13px] text-[var(--text-heading)]">
					Attach the error log
				</label>
			</div>
			{attach && (
				<>
					<p id="feedback-log-help" className="text-[12px] leading-snug text-[var(--text-muted)]">
						It goes along exactly as shown. Read it first: it lists errors and your browser.
					</p>
					<Textarea
						readOnly
						aria-label="The error log that goes along"
						aria-describedby="feedback-log-help"
						value={shown}
						rows={6}
						className="font-mono text-[12px] leading-snug md:text-[12px]"
					/>
				</>
			)}
		</section>
	);
}

export const LOG_UNREADABLE = 'The error log could not be read here, so none goes along.';
export const LOG_TOO_LONG = "Your message is too long to carry the error log as well, so none goes along. Shorten it, or use Settings → Advanced → Copy log.";
/** Where an attached log was cut: GitHub's prefilled link has a length limit (feedback-issue.ts). */
export const LOG_CUT = "\n… Older lines cut to fit GitHub's link limit. Settings → Advanced → Copy log has the whole log.";

/**
 * The longest head of `log` that `fits`, whole lines only, newest first (formatErrorLog lists the newest session first),
 * with LOG_CUT where it was cut. Null when not even the note fits.
 */
export function fitLog(log: string, fits: (log: string) => boolean): string | null {
	if (fits(log)) return log;
	const lines = log.split('\n');
	const head = (k: number) => `${lines.slice(0, k).join('\n')}${LOG_CUT}`;
	if (!fits(head(0))) return null;
	let lo = 0;
	let hi = lines.length - 1;
	while (lo < hi) {
		const mid = Math.ceil((lo + hi) / 2);
		if (fits(head(mid))) lo = mid;
		else hi = mid - 1;
	}
	return head(lo);
}
