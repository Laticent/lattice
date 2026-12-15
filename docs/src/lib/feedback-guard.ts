// THE GUARD for the chat's `open_feedback` tool (studio-watch PR6, owner 2026-12-15), run by the chat host on the
// person's own words before the feedback popup opens (mastro-agent.ts). Kept apart from feedback-intent.ts so its
// regexes load with the chat agent, not with the Studio's boot bundle.
//
// It is deterministic on purpose. "Feedback" in this app is usually about the person's own deck ("give me feedback on
// slide 3"), and treating that as a message for the Lattice team would hijack the one thing the chat is for. So a
// message counts only when it names us (or asks to report a bug or request a feature) AND says nothing about the deck.
// Deck words win every tie: a missed report costs a person one `/feedback`; a false one costs their answer.

// About the deck: slides and their parts (pages, sections, paragraphs, notes), the talk, a request for a critique.
const DECK =
	/\b(slides?|decks?|presentation|pitch|outline|speaker notes?|notes|pages?|sections?|paragraphs?|sentences?|intro(duction)?|documents?|agenda|summary|summaries|findings|figures|templates?|roadmap|bullets?|bullet points?|wording|headlines?|titles?|charts?|layouts?|critique|proofread|review (my|this|the)|rate (my|this)|improve (my|this|the)|what do you think (of|about)|how (does|is) (it|this) (look|read|flow))\b/i;
// THE OWNERSHIP RULE: "my" or "our" before a noun is the person's own work (my table, my cover, our company), whatever
// the noun, unless the noun is the person's own setup the app runs on (my laptop, my account, my export, my work).
const OWN_WORK = /\b(my|our)\s+(?!(account|accounts|export|exports|settings|key|keys|api key|browser|laptop|computer|machine|phone|tablet|ipad|mac|pc|subscription|data|work|connection|screen|model|license|plan)\b)[a-z]/i;
// Parts of the APP named like parts of a deck ("the notes panel", "the docs page"): stripped before the deck test, so a
// report about the Studio itself is not read as one about the person's slides.
const APP_PART = /\b[\w-]+ (panel|tab|button|menu|bar|toolbar|view|sheet|dialog|popup|sidebar)\b|\b(docs|doc|help|settings|login|sign-in|home|pricing|download) pages?\b/gi;
// Names us: the product, the app, the people who make it.
const US = /\b(lattice|the studio|this (app|tool|editor|site)|you guys|your (team|developers|devs)|the (team|developers|devs|makers)|whoever (makes|built) this)\b/i;
// Asks to report to us. A bare "report the …" is a task ("report the KPIs"), so a report needs a defect or feature word.
const REPORT =
	/\b(report (a|an|this|the|that) (bug|problem|issue|crash|error|glitch)|bug report|feature request|request a feature|send (you |us |the team )?feedback|give (you|the team) feedback|feedback (to|for) (you|the team|lattice)|how (do|can) i (report|send feedback|contact))/i;

/** Does `message` read as feedback for the Lattice team (true), or as anything else, deck feedback above all (false)? */
export function isFeedbackForUs(message: string): boolean {
	const text = message.trim();
	// `/feedback` is the command (feedback-intent.ts), handled before the model: never a tool call. Tested inline so this
	// lazy module imports nothing from the Studio's startup code.
	if (!text || /^\/feedback\b/i.test(text)) return false;
	if (OWN_WORK.test(text) || DECK.test(text.replace(APP_PART, ' '))) return false;
	return US.test(text) || REPORT.test(text);
}
