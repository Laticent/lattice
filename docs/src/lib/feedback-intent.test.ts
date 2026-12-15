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
	// Real reports that name an app part, which must not read as the deck (raise round 2).
	'the studio crashes when I open the notes panel',
	'Lattice docs page is broken',
	'I lost my work when Lattice crashed',
	'Lattice crashes on my laptop',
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
	// The card checker's misfires on #4243: content words the first DECK list missed.
	'Give me honest feedback on the lattice structure section',
	'Lattice diagram on page 4 needs more nodes',
	'send feedback on my opening paragraph',
	'feedback for you: my intro is weak, fix it',
	'Report the revenue figures from page 2',
	'report the issues in my document',
	'how do i report errors in my notes?',
	'Report a summary of my findings',
	'make a bug report template page',
	'Write a feature request page for our product roadmap',
	'tighten the wording of the agenda',
	'the bullet points on my third page are too long',
	// Round 2: the checker's phrasings the fix was NOT written against. A rule, not a word list: "my"/"our" + a noun
	// is the person's own work, and a bare "report the …" is a task, not a report to us.
	'report a problem with my table',
	'how do i report a typo in my quote',
	'Lattice: my footer overlaps the logo',
	'the studio: my diagram is crooked',
	'Give feedback to the team on my image placement',
	'report the numbers in my appendix',
	'send feedback on my cover',
	'Lattice is the name of our company, help me with the closing',
	'report a bug in my code sample',
	'Report the KPIs for this quarter',
	'feedback for you: the quote on my cover is too small',
	'can you report the risks in a table',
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
