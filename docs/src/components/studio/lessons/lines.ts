// LESSON LINES — every sentence a lesson says, in one table.
//
// Lessons speak through clips recorded ahead of time (tools/record-lesson-voice.mjs), so the set of
// lines has to be knowable without running a lesson: a branch the recorder never took would be a
// line with no clip. Lessons therefore say ONLY what is written here, and `lesson-voice.test.ts` fails
// on a `say:` or `missing:` written inline in a track. Reword a line here and its clip goes stale:
// the narrator plays the silent caption for it, and the same test fails until it is re-recorded.
//
// Pure data, no imports: the recorder reads this file straight from Node.
// Design record: engineering/decisions/2026-10-05-studio-lessons.md §Voice.

/** Lines any lesson may say. Recorded once, under `shared/`, not once per lesson. */
export const SHARED_LINES = {
	/** Said when the user waited out a turn and the lesson does the step itself. */
	takeover: 'No rush — I’ll do this one for you.',
	/** Said once New slide has split into Before | After (2026-10-27-slide-structure-strip.md §5). */
	after: 'To put the new slide next, press the button that says After this slide.',
	/** A phone on its side shows the slide alone, with no controls. */
	upright: 'Turn your phone upright, and we’ll go on from here.',
	/** The step's control is missing, or pressing it did nothing. The lesson ends here and is not marked done. */
	stuck: 'I can’t find the next step on this screen, so this lesson stops here. Nothing else in your deck changes.',
	/** Getting to the text, by the control each screen has for it. */
	openCompose: 'Your text is under Compose. Press it.',
	openSource: 'Your text is under Source. Press it.',
	editSlide: 'You’re reading your deck. Press Edit this slide to open its text.',
	expandEditor: 'Your text is folded away at the side. Press here to open it.',
	openPreview: 'Press Preview to see the slide.',
} as const;

/** Each lesson's own lines, keyed by lesson id and then by a name the track's code uses. They say "press", never "click"
 *  or "tap", so one recording is true on a mouse and on a touchscreen, and they name a control by what it shows. */
export const LESSON_LINES = {
	'new-deck': {
		press: 'Your decks live under the deck name at the top. Press it.',
		choose: 'Choose New deck.',
		done: 'A blank deck, saved as you type. Your other decks are in that same menu.',
	},
	'import-deck': {
		what: 'Import opens a deck from a file. It comes in as a new deck, and this one stays as it is.',
		kinds: 'Import opens a Markdown text file, a Feybon file, or a webpage saved from Feybon.',
		/** The limit people meet first: an ordinary PowerPoint is refused (deck-import.ts NO_SOURCE_PPTX). */
		exports: 'A PDF or PowerPoint opens only if Feybon made it, with Re-openable in Feybon turned on.',
		press: 'Your decks live under the deck name at the top. Press it.',
		row: 'Import deck is here. It asks for a file, so this time I’ll bring in a small sample.',
		pick: 'The sample is in the list with your own decks. Press it.',
		done: 'The sample is a deck of its own now. For your file, choose Import deck under the deck name.',
	},
	'write-slide': {
		/** Source: the Markdown is the lesson. */
		plain: 'A deck is plain text. Each slide you write here appears in the preview.',
		dashes: 'Three dashes on their own line start a new slide. A hash sign and a space start its heading.',
		/** Compose, the default since 2026-11-10: no markup to learn. */
		plainCompose: 'You write here the way you would in any document, and each slide appears in the preview.',
		headingCompose: 'To make a line the slide’s heading, start it with a hash sign and a space.',
		turn: 'Your turn: press these words and change one.',
		idle: 'Nothing has changed yet. Type over any word when you’re ready, and the slide will follow.',
		live: 'The slide follows every change you make.',
		made: 'I added a slide for you to try. Change any word and it follows. Undo takes it back.',
	},
	'add-slide': {
		press: 'To add a ready-made slide (a chart, a big number, a comparison), press New slide.',
		cards: 'Each card is one kind of slide. Type in the search box to find one by name.',
		pick: 'Pick a card. Blank is the simplest place to start.',
		placed: 'The new slide goes after the one you were on, ready for your words.',
	},
	'change-theme': {
		what: 'A palette sets the colors for the whole deck. Your words and layouts stay as they are.',
		menu: 'Press the menu, the three lines at the top right.',
		settings: 'Choose Settings.',
		appearance: 'Choose Appearance.',
		pick: 'Pick this palette.',
		back: 'Now go back to your slides. Press here.',
		/** A phone steps back through Settings and the menu too. */
		again: 'Press it once more.',
		last: 'Press it one last time.',
		done: 'Same slides, new colors. If nothing changed, this deck sets its own palette.',
	},
	present: {
		press: 'Present plays your deck full screen. Press Present.',
		keys: 'Use the arrow keys, or click, to move through the slides. Press Esc to stop.',
		swipe: 'Swipe to move through the slides. Press the slide once for the controls, then press the X to stop.',
	},
	'export-pdf': {
		share: 'Everything you can send someone is under Share. Press Share.',
		pdf: 'Press PDF.',
		download: 'When you’re ready, press Download PDF.',
		next: 'Next time, search “pdf” and pick Export as PDF to come straight here.',
	},
	// BUILDING — the slides people reach for after the first one.
	'add-chart': {
		what: 'A chart is a ready-made slide. You add it from the slide gallery.',
		press: 'Press New slide.',
		search: 'Typing in the search box narrows the gallery. I’ll type chart.',
		pick: 'Pick the bar chart.',
		edit: 'The numbers sit in the slide’s rows. Change one and the bars follow.',
	},
	'add-table': {
		what: 'A table slide lays out rows and columns for you, styled to match your deck.',
		press: 'Press New slide.',
		search: 'I’ll type table in the search box.',
		pick: 'Pick the table.',
		edit: 'Each line of text is a row, with an upright line between cells. To add a row, add a line of text.',
		/** Compose, the default (2026-11-10-compose-first.md): it shows the table as a table, with its own row buttons. */
		editCompose: 'Press a cell and type to change it. To add a row, press Insert row below.',
	},
	'add-comparison': {
		what: 'A comparison puts two options side by side and marks the one you recommend.',
		press: 'Press New slide.',
		search: 'I’ll type compare in the search box.',
		pick: 'Pick split compare.',
		edit: 'The second option gets the highlight. Put your recommendation there.',
	},
	'add-image': {
		what: 'An image slide shows one picture, sized to the slide.',
		press: 'Press New slide.',
		search: 'I’ll type image in the search box.',
		pick: 'Pick image.',
		edit: 'Replace the sample link with the address of your own picture.',
		/** Compose shows the picture, not its link: a press opens its panel. */
		editCompose: 'Press the picture, then Replace photo to use your own.',
	},
	'speaker-notes': {
		what: 'Speaker notes are for you. Present shows them to you, and the audience never sees them.',
		press: 'Notes live in Slide settings. Press here to open it.',
		/** A phone reaches them through the Deck button in its bar. */
		deck: 'Notes live with the slide’s settings. Press Deck.',
		slide: 'Choose Slide.',
		more: 'Press the three dots for more.',
		/** A desktop writing in Source has the button at the Craft stop only. */
		craft: 'Slide settings sits with the other panels. Press Craft to show them.',
		choose: 'Choose Slide settings.',
		tab: 'Choose the Asides tab.',
		write: 'Press here and write what you want to remember. It saves with the deck.',
	},
	// POLISH — checking and changing a deck that already has its words.
	coach: {
		what: 'Coach reads your whole deck and lists what could be better, most important first.',
		press: 'Press Coach.',
		/** A tablet keeps Coach in the menu; a desktop shows it at the Craft stop. */
		menu: 'Coach is in the menu, the three lines at the top right. Press it.',
		choose: 'Choose Coach.',
		craft: 'Coach sits with the other panels. Press Craft to show them.',
		list: 'These scores sum up the deck. Each finding below names its slide; press one to jump there.',
		next: 'Coach can fix some of these for you. To see how, search this app for “fix”.',
	},
	'fix-all': {
		what: 'Some problems have one sure fix, like a slide with no heading. Fix all applies every one of them.',
		nothing: 'Fix all has nothing to fix in this deck right now, so this lesson stops here.',
		press: 'Press Fix all.',
		/** A narrow editor folds it away. */
		more: 'Fix all is under the three dots above your text. Press them.',
		/** A phone has no bar above the text: Fix all is in its menu. */
		menu: 'Fix all is in the menu, the three lines at the top right. Press the menu.',
		choose: 'Choose Fix all issues.',
		undo: 'Each fix is in your text, and Undo takes it back.',
	},
	reshape: {
		what: 'Every slide has a layout. You can change how it looks and keep every word.',
		unavailable: 'This slide has only one look. Go to another slide, like a chart, and start this lesson again.',
		press: 'This button names the slide’s layout. Press it.',
		pick: 'Each of these is the same words with another look. Pick this one.',
		close: 'Press Done.',
		/** Source has the Reshape button instead, when its bar has room. */
		reshape: 'Press Reshape.',
		compose: 'Layouts are easiest to change in Compose. Press Compose.',
		done: 'Same words, new look. Do the same again to change it back.',
	},
	'light-dark': {
		what: 'Light or dark changes the app and your slides. A deck that sets its own keeps it.',
		menu: 'Press the menu, the three lines at the top right.',
		dark: 'Press the moon for dark.',
		light: 'Press the sun for light.',
		done: 'Only the colors changed. The sun and the moon are always at the bottom of the menu.',
	},
	// SHARING — handing the finished deck to someone who does not use Feybon.
	'share-html': {
		what: 'A webpage is one file that plays your deck in any browser, even offline. Nobody needs Feybon to open it.',
		share: 'It lives under Share. Press Share.',
		html: 'Press Webpage.',
		download: 'Choose light or dark, and whether your speaker notes come along, then press Download webpage.',
		next: 'Send that file like any other. Whoever opens it can page through the slides or press Present.',
	},
	'share-pptx': {
		what: 'Feybon can save your deck as a PowerPoint file, with every slide in order.',
		share: 'It lives under Share. Press Share.',
		pptx: 'Press PowerPoint.',
		editable: 'Turn on Editable text if someone will change the words in PowerPoint.',
		download: 'When you’re ready, press Download PowerPoint.',
		next: 'Without Editable text, each slide arrives as a picture that looks exactly like yours.',
	},
} as const satisfies Record<string, Record<string, string>>;

export type LessonId = keyof typeof LESSON_LINES;

/** The folder a lesson's clips live in under `/lesson-voice/`; shared lines live in `shared/`. */
export const SHARED_VOICE_DIR = 'shared';
