---
title: Pentimento
description: A philosophy of interaction for any tool. Every mark can be taken back, so the tool acts first, asks only when it cannot, and doesn't throw your work away when you cancel.
---

> **pentimento** (pen-tih-MEN-toh), *noun*. From Italian *pentimento*,
> "repentance," from *pentirsi*, "to repent, to change one's mind." In a painting, an earlier stroke the artist painted
> over, sometimes still visible beneath the finished picture.

Every tool you use has asked you, *Are you sure?* You were. You'd just
decided. So you clicked Yes without reading, and kept clicking, until the
question meant nothing. On the one day it mattered, it protected no one.

And Cancel is worse. Press Escape halfway through an edit and most tools
take you at your word, then throw the work away. One reflexive key, and ten
minutes are gone. So people learn to fear the very button meant to keep
them safe.

Undo offers a way out. If Undo can take something back, the tool doesn't
need to ask. It does what you said, and lets you change your mind after,
even about canceling. It holds for any tool people make things in. We call it Pentimento.

## 1. "Are you sure?" protects no one

A confirmation dialog looks like care. It's really the tool handing its
own risk to you, at the worst possible moment: right after you've made up
your mind. People answer it the only sensible way, by not reading it. Aza Raskin made this case in 2007: a warning you see every day is a
warning you no longer see.

The dialog fails twice. It slows down the hundred times you meant it, and
it doesn't stop the one time you didn't. Undo does both jobs better. It
costs nothing when you're right, and it saves you when you're wrong.

## 2. If Undo can take it back, the tool shouldn't ask

So every moment where a tool might interrupt someone comes down to one
question: **can Undo take this back?**

If it can, act. Do what the person said, and let Undo be the safety net.
If it can't, because it can't be recalled or it reaches someone else, that's where a question earns its place. Ask then, and only
then, and say exactly what will be lost. A button on that question names the act, *Send to 40 people* or *Delete
for everyone*, never *OK*.

A tool that has to ask has usually failed earlier. Make the action
reversible, and the dialog can go.

## 3. Most edits should land as you make them

Change a color, retitle a slide, move a block: the change appears as you
make it. There's no Save, because there's nothing to save. Undo already
holds every step. When you're finished, **Done** closes the panel. Tap
anywhere outside it and the panel closes the same way, keeping what you did. A tap outside is often an accident, and even when
it isn't, closing shouldn't cost you anything.

That's how the work should feel most of the time: you act, and the tool
keeps up.

## 4. Cancel shouldn't throw anything away

If Undo can take any mark back, then canceling is another mark.

Press **Escape** in a panel and it does what Escape has always meant: it
cancels. Everything you did since the panel opened is taken back, and the
panel closes. But the tool records that cancel as one more step, the way
it records any edit. A small note says *Changes discarded*, with an
**Undo** button. Press it, and the work comes back, exactly as you left it. Keep working
and the cancel stays in the history like any other step: step back to it
with Undo, and the work returns.

Canceling works the way a pentimento does. Look closely at an old canvas
and you can sometimes see an arm that was raised, then lowered. The stroke
is painted over, not scraped off.

Escape works at two sizes. In a panel, it cancels the whole panel, from whichever of the panel's fields you pressed it
in. In a single field you edit in place, a line of slide text or a title, it puts that field's old text back and
nothing else.

So Escape never loses work, which is the point. In a panel it takes the
edit back as a step you can undo; in a form you save, it closes and keeps
your draft (below). Either way, it's safe to press. A key people are
afraid of is a key that doesn't do its job.

## 5. A delete should leave something behind

Delete is where most tools lose their nerve. They ask *Are you sure?*,
and if you say yes, the thing is gone before the dialog closes. A
Pentimento tool does the opposite. It deletes at once, no question, and
a note says what went, with an **Undo** button.

That only works if the thing isn't really gone. So the tool doesn't erase
what you deleted. It marks it deleted and keeps it out of sight for a stated time, and the
note says how long: long enough that you'll notice the mistake, short
enough that the space comes back. The note's Undo button takes the mark off, and so does the list of
deleted things if you only notice later. If you want it gone now, the list erases it. When the time is up, the tool
clears it for good. Until then, a deleted file is a stroke painted over, still there if you
need it.

Where this can't hold, a shared file or storage the tool doesn't
control, the question comes back.

## 6. A draft survives when you walk away

A few things live where Undo can't reach: a record stored outside the
document, an account setting, a form you fill in and send. Those get a
real commit, one button named for what it does, **Save** or *Download
PDF*.

Canceling a change is a choice, and you can take it back. Walking away
isn't a choice at all. You got interrupted, the phone rang, the tab
closed. So when you leave a form like that, the tool keeps what you typed
as a draft, and tells you so when you return: *Unsaved draft from 3:42*,
with a way to discard it. Escape and a tap outside work the same way here: they close the form and
keep the draft. Nothing asks *Discard changes?* on the way out.
The one exception is a secret, a password or a key, which the tool never keeps behind your back. Drafts stay on this device
until you send or discard them.

## 7. One edit, start to finish, no questions

You select a phrase on a slide and open the link panel. You paste a URL,
then notice it's the wrong one, the staging site, so you start editing it.
Halfway through, you change your mind about the whole thing and press
Escape. The panel closes, the phrase is plain text again, and a note says
*Changes discarded*.

A second later you realize the link was right after all. You press Undo,
and the link is back, the half-fixed URL included, exactly as you left
it. Then you open the panel again, finish the fix, and press Done.

Nothing in that story asked you a question. Nothing in it was lost.

## 8. What Undo has to promise for any of this to hold

A philosophy built on Undo is only as good as the Undo underneath it. In Feybon that's **Filo**, the undo history behind every document; its
edit sessions, which make a cancel one step, are being built now.
Any tool that wants to work this way needs the same five promises from its own:

- **It remembers long enough.** If Undo forgets what you did when the tab
  closes, every bold click was a bet, and people stop betting.
- **It covers only your own work.** Canceling takes back what you did in
  that panel. If someone else's change landed in between, the tool says
  so and keeps both, rather than undoing theirs.
- **A cancel is a step like any other.** Undo can take it back, and an
  empty cancel records nothing.
- **A delete keeps what it deleted.** Until the grace period ends, the
  bytes stay where Undo can reach them.
- **It's easy to find.** An Undo you can't see might as well not exist, so the note that offers it is announced to screen readers, stays until
  you act or move on, never on a timer alone, and the Undo shortcut works
  from wherever focus lands.

## 9. Where Undo runs out, ask

Some things can't come back, and pretending otherwise is the one dishonest
move this philosophy could make. A message, once sent, is in someone else's inbox.
A payment has moved. A file deleted from someone else's shared folder is
gone from their screen, whatever your history says.

Those are the moments that deserve a question, and a good one: what will
happen, to whom, and a button that names it. Because the tool asks so
rarely, people actually read it.

## 10. The painter's mistake is still on the canvas

The painters who left pentimenti weren't careless. They were confident enough to try
a stroke, look at it, and paint over it, knowing the canvas would hold. A good tool should hold too.

---

**Sources.** Aza Raskin, [Never use a warning when you mean undo](https://alistapart.com/article/neveruseawarning/).
Apple Human Interface Guidelines: [Undo and redo](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo),
[Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts),
[Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers).
Material Design 3: [Snackbars](https://m3.material.io/components/snackbar/guidelines).
Nielsen Norman Group: [Confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/).

**In Feybon.** [Feybon Studio](https://feybon.studio/) is adopting Pentimento. The
binding rules for anyone building a Feybon surface live in
[`design/editorial.md`](https://github.com/Laticent/feybon/blob/main/design/editorial.md).
The convictions behind the rest of Feybon are on [Principles](/principles/).
