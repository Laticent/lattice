/**
 * The Present voice pill's words: who is reading, or who the read is waiting for.
 *
 * Two pieces of state feed it, and they settle separately:
 *   · `selected` (useSelectedVoiceLabel): the selected voice, "Loading voice… n%" while it warms, then its name.
 *   · `rung` (useReadAloud): the voice the reader chose for this read, null until its first read has chosen.
 * On the FIRST read the voice turns ready through one async chain (voiceAvailability) and the reader picks its rung
 * through another (after prepareSelectedVoice), in either order. When the voice won, the pill fell through to
 * "Captions" between the two — "Loading voice… 42% → Captions → Heart · on-device" — though nothing was read on
 * captions (model-spine.spec.ts "Present waits for the on-device voice", 1 run in 70). While a read is in flight and
 * has not chosen yet, the pill names the selected voice it is about to speak in. A read that then gives up on the voice
 * sets the rung to `silent`, and the pill says Captions. A member following the presenter's room voice (`room`) waits
 * for the PRESENTER, so a read that has not chosen yet says Presenter, never the member's own selected voice.
 */
export function voicePillLabel({
	rung,
	playing,
	room = false,
	selected,
}: {
	rung: string | null;
	playing: boolean;
	/** The room voice is on: this member follows the presenter and hears the presenter's voice. */
	room?: boolean;
	selected: { label: string | null; loading: boolean };
}): string {
	if (rung === 'room') return 'Presenter';
	if (selected.loading) return selected.label as string;
	if (rung && rung !== 'silent') return selected.label ?? 'Voice';
	if (rung === null && playing && room) return 'Presenter';
	if (rung === null && playing && selected.label) return selected.label;
	return 'Captions';
}
