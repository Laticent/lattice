studio: +251

The Studio architect's authoring rules (docs/src/lib/architect-knowledge.js) learn that bold is
emphasis, never structure (W3, #3572): the model that writes decks in the Studio is told never to
write `- **Title.** body`, and that a math theorem card's label is a `### heading`. Without it the
model keeps writing the retired form, which now renders as one long title. The sentence replaces the
card-style rule's old reason ("the body would inherit the title's bold"), so the eager `architect`
chunk grows by a few bytes: studio eagerJsGz measured 633.6KB against its 633.7KB ceiling.
