import { describe, expect, it } from 'vitest';
import { feedbackCommand } from './feedback-intent';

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
