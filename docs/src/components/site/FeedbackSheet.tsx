import { Check, Copy, MessageSquareHeart } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { PanelBody, PanelHeader, PanelSheet } from '@/components/ui/panel';
import { Textarea } from '@/components/ui/textarea';
import { buildFeedbackIssueUrl, captureFeedbackContext, feedbackIssueFits } from '@/lib/feedback-issue';
import { useAppVersion } from '@/lib/use-app-version';

// Only the Studio passes an error log, so the checkbox and its review box load there alone, never with the site header.
const FeedbackAttachLog = React.lazy(() => import('./FeedbackAttachLog').then((m) => ({ default: m.FeedbackAttachLog })));


/**
 * The one "send feedback" surface, shared by the sitewide header and the
 * Studio topbar. No GitHub token: it builds a pre-filled issue URL
 * (feedback-issue.ts) and hands the user to GitHub to review and submit it
 * under their own account.
 */
export function FeedbackSheet({
	open,
	onOpenChange,
	area,
	context,
	prefill = '',
	errorLog,
}: {
	open: boolean;
	onOpenChange: (v: boolean) => void;
	/** Where this was opened from — folds into the auto-captured context (e.g. "Studio"). */
	area?: string;
	/** Extra diagnostic lines specific to the calling surface (e.g. the open deck's title). */
	context?: Record<string, string>;
	/** Text to start from: the words after `/feedback`, or the chat message that offered this popup. */
	prefill?: string;
	/**
	 * The Studio's error log (lib/error-log.ts), loaded only when the person asks to attach it, so the popup's own
	 * bundle stays lean. Omitted (the docs site), the popup offers no log.
	 */
	errorLog?: () => Promise<string>;
}) {
	// ONE text box, kept simple on the owner's word (2026-12-15): what you write is the report; its first line is the
	// issue's title. A draft survives closing the popup (Pentimento: a form you send keeps your draft); a prefill
	// replaces it only when there is one.
	const [text, setText] = React.useState('');
	React.useEffect(() => {
		if (open && prefill) setText(prefill);
	}, [open, prefill]);

	// ATTACH THE ERROR LOG (owner: "Attachable, with review"): off by default, and the person sees every word before
	// it goes. Ticking it loads the log and shows it below; only then does it join the report. Unticked, nothing of it
	// is read. The log is read fresh each time the box is ticked, so a later error is not missed.
	const [attachLog, setAttachLog] = React.useState(false);
	const [log, setLog] = React.useState<string | null>(null);
	const [logFailed, setLogFailed] = React.useState(false);
	// The log as it goes: FeedbackAttachLog cuts its oldest lines to fit GitHub's link limit, and shows exactly this.
	const [fitted, setFitted] = React.useState<string | null>(null);
	React.useEffect(() => {
		setLog(null);
		setFitted(null);
		setLogFailed(false);
		if (!attachLog || !errorLog) return;
		let live = true;
		errorLog().then(
			(t) => live && setLog(t),
			() => live && setLogFailed(true),
		);
		return () => {
			live = false;
		};
	}, [attachLog, errorLog]);

	const trimmed = text.trim();
	const canSubmit = trimmed.length > 0;
	const summary = (trimmed.split('\n')[0] ?? '').slice(0, 80);
	const app = useAppVersion();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `trimmed` is a dependency on purpose, so the captured context (its time, the viewport) is as fresh as the text.
	const diagnostics = React.useMemo(() => captureFeedbackContext({ Area: area ?? 'Site', ...context, ...(app ? { 'Desktop app': app } : {}) }), [area, context, trimmed, app]);
	const withLog = React.useCallback((l: string) => `${trimmed}\n\n<details><summary>Error log</summary>\n\n\`\`\`\n${l}\n\`\`\`\n</details>`, [trimmed]);
	const fits = React.useCallback((l: string) => feedbackIssueFits({ category: 'other', summary, details: withLog(l), context: diagnostics }), [summary, withLog, diagnostics]);
	const details = attachLog && fitted !== null ? withLog(fitted) : trimmed;

	// A real <a href> — not window.open() — so the click is a genuine browser
	// navigation a popup blocker won't intercept, keyboard/middle-click/"open in
	// new tab" all work, and there's a real URL to inspect before following it.
	// A body too long for the link is cut there (feedback-issue.ts); the draft then stays, so the hint in the issue is true.
	const cut = !feedbackIssueFits({ category: 'other', summary, details, context: diagnostics });
	const feedbackUrl = React.useMemo(() => buildFeedbackIssueUrl({ category: 'other', summary, details, context: diagnostics, cutHint: 'Your full text is still in the feedback popup: open it again to copy the rest.' }), [summary, details, diagnostics]);
	// What goes along besides the words, named truthfully: the surface's own context lines (the Studio's deck and theme).
	const extras = Object.keys(context ?? {}).map((k) => k.toLowerCase());

	// On a phone with the GitHub app installed, tapping a github.com link hands
	// off to the app (iOS Universal Links / Android App Links) — and the app has
	// no "new issue, pre-filled from a URL" screen, so it just opens to nothing
	// useful. We have no server to bounce the click through a different domain
	// first (the usual fix), so the honest fallback is: let the user copy the
	// URL and paste it into their own browser's address bar — a pasted URL is a
	// typed navigation, which the OS does NOT hand off to the app.
	const [copied, setCopied] = React.useState(false);
	const copyTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	React.useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
	const copyLink = async () => {
		try {
			await navigator.clipboard.writeText(feedbackUrl);
			setCopied(true);
			if (copyTimer.current) clearTimeout(copyTimer.current);
			copyTimer.current = setTimeout(() => setCopied(false), 1600);
		} catch {
			/* clipboard unavailable (permissions/insecure context) — Open on GitHub still works */
		}
	};

	return (
		<PanelSheet open={open} onOpenChange={onOpenChange} side="right" width="md">
			<PanelHeader icon={<MessageSquareHeart />} title="Send feedback" />
			<PanelBody className="space-y-4">
				<section className="space-y-1.5">
					<label htmlFor="feedback-text" className="block text-[13px] font-semibold text-[var(--text-heading)]">
						Feedback for the Feybon team
					</label>
					<p id="feedback-text-help" className="text-[12px] leading-snug text-[var(--text-muted)]">
						Tell us what broke or what you'd like. Nothing is sent from here: it opens on GitHub, filled in, and you post it yourself.
					</p>
					<Textarea
						id="feedback-text"
						aria-describedby="feedback-text-help"
						value={text}
						onChange={(e) => setText(e.target.value)}
						rows={7}
						placeholder="What were you doing, what happened, and what did you expect?"
					/>
				</section>
				{errorLog && (
					<React.Suspense fallback={null}>
						<FeedbackAttachLog attach={attachLog} onAttach={setAttachLog} log={log} failed={logFailed} fits={fits} onFitted={setFitted} />
					</React.Suspense>
				)}
				<p className="text-[11px] leading-relaxed text-muted-foreground">
					Your {diagnostics.Version ? 'Feybon version, ' : ''}page, screen size and browser go along so we can reproduce it{extras.length ? `, with the ${extras.join(' and ')} name${extras.length > 1 ? 's' : ''}` : ''}
					{errorLog ? ', and the error log if you attach it' : ''}. GitHub shows all of it before you post.
				</p>
				{/* Cancel and the act itself (design/editorial.md §Studio buttons that commit): posting leaves the device, so it is
				    named for what it does, never OK. Cancel closes and keeps the draft. */}
				<div className="flex flex-col gap-2 sm:flex-row-reverse">
					{canSubmit ? (
						<Button asChild className="sm:flex-1">
							<a href={feedbackUrl} target="_blank" rel="noreferrer noopener" onClick={() => { if (!cut) setText(''); setAttachLog(false); onOpenChange(false); }}>
								Open on GitHub
							</a>
						</Button>
					) : (
						<Button type="button" className="sm:flex-1" disabled aria-disabled="true">
							Open on GitHub
						</Button>
					)}
					<Button type="button" variant="outline" className="sm:flex-1" onClick={() => onOpenChange(false)}>
						Cancel
					</Button>
				</div>
				{canSubmit && (
					<div className="space-y-1.5">
						<Button type="button" variant="ghost" size="sm" className="w-full gap-1.5" onClick={copyLink}>
							{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
							{copied ? 'Copied' : 'Copy link instead'}
						</Button>
						<p className="text-center text-[11px] leading-relaxed text-muted-foreground">
							If GitHub's app opens instead and looks empty, copy the link and paste it into your browser's address bar.
						</p>
					</div>
				)}
			</PanelBody>
		</PanelSheet>
	);
}
