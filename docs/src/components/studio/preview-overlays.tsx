import * as React from 'react';
import type { DraftRender } from './ChatDraftPreview';
import type { ChatDraft } from './change-card-types';
import type { LensFile } from './LensFilePreview';
import { lazyPart } from './lazy-part';

// THE READ-ONLY PREVIEWS OVER THE STUDIO, placed in one spot each: the chat's draft (ChatDraftPreview) and the reader's
// file of a view (LensFilePreview). `where="pane"` is inside the preview pane, for the previews that lie over it;
// `where="root"` is at the shell's root, for those that open as a sheet. A draft wins over a file: both are what the
// author asked to see last, and the draft carries an Apply. Each module loads on its first use.

const ChatDraftPreview = lazyPart(() => import('./ChatDraftPreview').then((m) => ({ default: m.ChatDraftPreview })));
const LensFilePreview = lazyPart(() => import('./LensFilePreview').then((m) => ({ default: m.LensFilePreview })));

export function PreviewOverlays({ where, chatDraft, lensFile, source, chatSheet, fileSheet, render, frameStyle, onCloseChat, onCloseFile }: {
	where: 'pane' | 'root';
	chatDraft: ChatDraft | null;
	lensFile: LensFile | null;
	source: string;
	/** The chat is a sheet (a phone): its draft opens as a sheet. */
	chatSheet: boolean;
	/** Reader views is a sheet (a tablet, a phone): the file opens as a sheet above it, or its scrim would cover it. */
	fileSheet: boolean;
	render: DraftRender;
	/** The pane's slide box; a sheet keeps only its aspect ratio. */
	frameStyle: React.CSSProperties;
	onCloseChat: () => void;
	onCloseFile: () => void;
}) {
	const sheet = where === 'root';
	const style = sheet ? { aspectRatio: frameStyle.aspectRatio } : frameStyle;
	const variant = sheet ? 'sheet' : 'pane';
	if (chatDraft && chatSheet === sheet)
		return (
			<React.Suspense fallback={null}>
				<ChatDraftPreview draft={chatDraft} current={source} variant={variant} onClose={onCloseChat} render={render} frameStyle={style} />
			</React.Suspense>
		);
	if (!chatDraft && lensFile && fileSheet === sheet)
		return (
			<React.Suspense fallback={null}>
				<LensFilePreview file={lensFile} variant={variant} onClose={onCloseFile} render={render} frameStyle={style} />
			</React.Suspense>
		);
	return null;
}
