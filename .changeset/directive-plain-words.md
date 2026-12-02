---
---

The docs sentences that define a slide's record now name it in plain words, `@meta{layout=NAME}`, beside the HTML comment you type (`<!-- @meta{layout=NAME} -->`). Search indexers and AI tools that strip HTML comments used to drop the record from these sentences, leaving "…, the slide's record, picks the component" with the record itself missing. The change covers the authoring guide (three sentences), getting started and the LFM spec intro, and a docs test fails if a stripped page loses the name again (#3522). The agent kits have the same exposure and are tracked in #3736.
