// THE GUARD for the chat's `open_feedback` tool (studio-watch PR6, owner 2026-12-15), run by the chat host on the
// person's own words before the feedback popup opens (mastro-agent.ts). Kept apart from feedback-intent.ts so its
// regexes load with the chat agent, not with the Studio's boot bundle.
//
// It is deterministic on purpose. "Feedback" in this app is usually about the person's own deck ("give me feedback on
// slide 3"), and treating that as a message for the Lattice team would hijack the one thing the chat is for. So a
// message counts only when it names us (or asks to report a bug or request a feature) AND says nothing about the deck.
// Deck words win every tie: a missed report costs a person one `/feedback`; a false one costs their answer.

import { feedbackCommand } from './feedback-intent';

// About the deck: slides and their parts (pages, sections, paragraphs, notes), the talk, a request for a critique. Any of these and the message is the person's own work.
const DECK =
	/\b(slides?|decks?|presentation|pitch|outline|speaker notes?|notes|pages?|sections?|paragraphs?|sentences?|intro(duction)?|documents?|agenda|summary|summaries|findings|figures|templates?|roadmap|bullets?|bullet points?|wording|headlines?|titles?|charts?|layouts?|my (talk|speech|draft|story|script|content|writing)|critique|proofread|review (my|this|the)|rate (my|this)|improve (my|this|the)|what do you think (of|about)|how (does|is) (it|this) (look|read|flow))\b/i;
// Names us: the product, the app, the people who make it.
const US = /\b(lattice|the studio|this (app|tool|editor|site)|you guys|your (team|developers|devs)|the (team|developers|devs|makers)|whoever (makes|built) this)\b/i;
// Asks to report to us, whatever it names.
const REPORT =
	/\b(report (a|an|this|the|it)\b|bug report|feature request|request a feature|send (you |us |the team )?feedback|give (you|the team) feedback|feedback (to|for) (you|the team|lattice)|how (do|can) i (report|send feedback|contact))/i;

/** Does `message` read as feedback for the Lattice team (true), or as anything else, deck feedback above all (false)? */
export function isFeedbackForUs(message: string): boolean {
	const text = message.trim();
	if (!text || feedbackCommand(text)) return false;
	if (DECK.test(text)) return false;
	return US.test(text) || REPORT.test(text);
}
