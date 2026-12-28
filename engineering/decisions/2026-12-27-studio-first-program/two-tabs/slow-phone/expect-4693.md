# What I expect from the first draft of the full repair (#4693)

Written before building it and without opening its tests. I read its description and its list of files only.
Head `9bb1fa37f` (steps 1 and 2 of 5), against `main` at its base, `63d3d816b`.

| Case | `main` so far | What I expect of the draft |
|---|---|---|
| Three tabs, slowed, no stopping | doubled in 19 of 20 | every run right |
| Two tabs opened together, desktop | wrong in most runs | every run right |
| New tab opened over a stopped tab's unsaved word, first tab wakes | doubled in 20 of 20 | right. If the startup copy still hands the word to the new tab as its own typing (step 3 is not built), it can still double |
| Stopped tab never runs again, the other tab is typed in | word lost up to 1 s | the desk expects it to stay lost until step 3. The description says a record is kept at once and any page takes it in, so it may already be right |
| Three tabs, slowed, tabs stopped | lost in 10 of 20 | fewer losses, no doubled line |
| Tab closed with Ctrl+W right after the last letter | lost up to 0.45 s | right only if the record is written before the 400 ms autosave, or as the page hides |
| The slow desktop first visit of 4 s, then two tabs (#4660) | lost in 7 of 7 | right |
| Correct and delete across tabs | right | right |

**A stop, whatever the case:** a word or line doubled, deleted text back, or a word lost where `main` keeps it.

**Also to watch, because the design adds them**
- A stopped tab that holds the deck's lock: does the tab in front still keep its own text safe?
- Records left behind in localStorage after everything is saved and closed.
- The word is there at the next start, but late: how long until it shows?
