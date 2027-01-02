// Which of a lesson's lines ask the person to press something now. Read by lessons-every-device.spec.ts and, on a real iOS
// screen, by scripts/ios-safari/lessons.mjs, which Node runs as it stands: keep this file to types Node can strip.
import { LESSON_LINES } from '../src/components/studio/lessons/lines.ts';

/** Lines that say "press" or "choose" about something the person may do later: nothing to press yet, or a download. */
const NOT_A_TURN = new Set<string>([
	LESSON_LINES['light-dark'].deck,
	LESSON_LINES['import-deck'].done,
	LESSON_LINES.present.keys,
	LESSON_LINES.present.swipe,
	LESSON_LINES['export-pdf'].download,
	LESSON_LINES['export-pdf'].next,
	LESSON_LINES['add-table'].editCompose,
	LESSON_LINES['add-image'].edit,
	LESSON_LINES['add-image'].editCompose,
	LESSON_LINES['speaker-notes'].stage,
	LESSON_LINES['speaker-notes'].share,
	LESSON_LINES['fix-all'].sample,
	LESSON_LINES.reshape.layouts,
	LESSON_LINES.coach.list,
	LESSON_LINES['share-html'].download,
	LESSON_LINES['share-html'].next,
	LESSON_LINES['share-pptx'].download,
	LESSON_LINES['write-slide'].idle,
]);
export const isTurn = (line: string): boolean => /\b(press|choose|pick)\b(?! anywhere)/i.test(line) && !NOT_A_TURN.has(line);
