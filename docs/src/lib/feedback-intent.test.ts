import { describe, expect, it } from 'vitest';
import { isFeedbackForUs } from './feedback-guard';
import { feedbackCommand } from './feedback-intent';

// The owner's worry, as a table: "feedback" about the person's own deck must never read as feedback for us.
const FOR_US = [
	'I have feedback for you guys',
	'Lattice keeps crashing when I export',
	'the export is broken, how do I report it?',
	'How do I report a bug?',
	'I have a feature request',
	'Can I send you feedback about the app?',
	'this app is great, thanks to the team',
	'The Studio froze twice today',
	'how can I contact whoever makes this',
	'Feedback for Lattice: dark mode is too dim',
];
const NOT_US = [
	'Give me feedback on slide 3',
	'feedback on my slides please',
	'What do you think of this deck?',
	'Can you review my outline?',
	'Critique my pitch',
	'Is the title on slide 2 too long?',
	'make the chart on the lattice structures slide bigger',
	'rate my presentation',
	'improve the headline',
	'proofread my speaker notes',
	'How does it read?',
	'Add a slide about our bug report process',
	'',
	'/feedback the export is broken',
];

describe('isFeedbackForUs — feedback for the Lattice team, never about the deck', () => {
	it.each(FOR_US)('for us: %s', (m) => expect(isFeedbackForUs(m)).toBe(true));
	it.each(NOT_US)('not for us: %s', (m) => expect(isFeedbackForUs(m)).toBe(false));
});

describe('feedbackCommand — /feedback in the chat', () => {
	it('is the command, with or without text, in any case', () => {
		expect(feedbackCommand('/feedback')).toEqual({ prefill: '' });
		expect(feedbackCommand('  /Feedback  the export is broken ')).toEqual({ prefill: 'the export is broken' });
		expect(feedbackCommand('/feedback\nline one\nline two')).toEqual({ prefill: 'line one\nline two' });
	});
	it('is not the command anywhere else', () => {
		expect(feedbackCommand('please /feedback')).toBeNull();
		expect(feedbackCommand('/feedbacks')).toBeNull();
		expect(feedbackCommand('feedback')).toBeNull();
	});
});
