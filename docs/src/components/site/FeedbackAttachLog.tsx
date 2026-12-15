import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';

/**
 * "Attach the error log" in the feedback popup (FeedbackSheet.tsx): the checkbox, and once ticked, the whole log as it
 * will go, for the person to read first. Lazy, because only the Studio passes a log.
 */
export function FeedbackAttachLog({ attach, onAttach, log, failed }: { attach: boolean; onAttach: (v: boolean) => void; log: string | null; failed: boolean }) {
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
						value={failed ? 'The error log could not be read here, so none goes along.' : (log ?? 'Reading the error log…')}
						rows={6}
						className="font-mono text-[12px] leading-snug md:text-[12px]"
					/>
				</>
			)}
		</section>
	);
}
