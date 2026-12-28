# What counts as a clean iPhone Simulator run for #4612

Written before the run. The script decides; nobody reads the pictures into a pass.

**Compared:** `main` at the commit merged into #4612 last and the head of #4612, both named in the command, both built on the Mac by the same command, in one Safari, on one phone.

**Clean means all of this:**
1. Every line the script prints as a check says `ok`. One `FAIL` and the run is not clean.
2. Every part A to J ran to its end. A part that stopped is a failed check, not a skipped one.
3. Nothing is tried twice inside the script. If the harness itself needs a second start (no Safari session, so no check ran), the card says so. If any check ran and failed, a second run does not erase it: the card shows both.
4. The commit the script prints for the PR is the PR's head when the card is graded.

**How a check can fail**
- **Same look:** every computed style of every element on the slide, with its before and after marks, is the same as on main. The slide must have more than 3 elements, loaded fonts and an accent color, or two empty slides would match. One deliberate difference of 0.013 px must be seen.
- **Right palette:** the accent on the slide is the one the palette's own file names, and 18 palettes give 18 different sets of colors.
- **Sideways pictures:** compared pixel by pixel; at most 1 pixel in 1,000 may differ, by at most 4 of 255.
- **Never reloaded:** a mark left on the page at the start is still there at the end.
- **Still loading:** the server holds a palette's file back, and the script checks that it is waiting before it picks the next one.
- **Offline:** the server is stopped, and a file never fetched before must fail to load.
- **Export:** main's file is made twice and must match itself before it is compared.
- **Memory:** everything Safari holds for pages, over what it holds on a bare page just before, read after 10 and after 20 palette changes, each time after a low-memory warning so that caches it would give back do not count. Three rounds a side, alternating. By the median of three, new may be at most 5% above main after 10, and not above main after 20.

**Not covered:** a real iPhone, and speed. The Simulator runs on the Mac's processor, so no time from it is reported as a phone's.
