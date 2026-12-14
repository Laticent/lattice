---
title: Pentimento
description: A philosophy of interaction for any tool. Every mark can be taken back, so the tool acts first, asks only when it cannot, and doesn't throw your work away when you cancel.
---

> **pentimento** (pen-tih-MEN-toh), *noun*. From Italian *pentirsi*, "to
> change one's mind." In a painting, an earlier stroke the artist painted
> over, sometimes still visible beneath the finished picture.

Every tool you use has asked you, *Are you sure?* You were. You'd just
decided. So you clicked Yes without reading, and kept clicking, until the
question meant nothing. On the one day it mattered, it protected no one.

And Cancel is worse. Press Escape halfway through an edit and most tools
take you at your word, then throw the work away. One reflexive key, and ten
minutes are gone. So people learn to fear the very button meant to keep
them safe.

There's a better deal. If Undo can take something back, the tool doesn't
need to ask. It does what you said, and lets you change your mind after,
even about canceling. That's the whole philosophy, and it holds for any
tool people make things in, not one app. We call it Pentimento.

## 1. "Are you sure?" protects no one

A confirmation dialog looks like care. It's really the tool handing its
own risk to you, at the worst possible moment: right after you've made up
your mind. People answer it the only sensible way, by not reading it. Aza
Raskin made this argument years ago: a warning you see every day is a
warning you no longer see.

The dialog fails twice. It slows down the hundred times you meant it, and
it doesn't stop the one time you didn't. Undo does both jobs better. It
costs nothing when you're right, and it saves you when you're wrong.

## 2. If Undo can take it back, the tool shouldn't ask

So every moment where a tool might interrupt someone comes down to one
question: **can Undo take this back?**

If it can, act. Do what the person said, and let Undo be the safety net.
If it can't, because the thing is gone for good or because it lands on
someone else, that's where a question earns its place. Ask then, and only
then, and say exactly what will be lost. A button on that question names
the act, *Delete deck*, never *OK*.

A tool that has to ask has usually failed earlier. Make the action
reversible, and the dialog can go.

## 3. Most edits should land as you make them

Change a color, retitle a slide, move a block: the change appears as you
make it. There's no Save, because there's nothing to save. Undo already
holds every step. When you're finished, **Done** closes the panel. Tap
anywhere outside it and the panel closes the same way, keeping what you
did, because on a phone most taps outside are accidents, and an accident
should cost nothing.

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

In a painting, a pentimento is an earlier stroke the artist painted over.
Look closely at an old canvas and you can sometimes still see it beneath
the surface: an arm that was raised, then lowered. Canceling works the same
way here. The stroke is painted over, not scraped off.

So Escape becomes safe to press, which is the point. A key people are
afraid of is a key that doesn't do its job.

## 5. A draft survives when you walk away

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
The one exception is a secret, a password or a key, which the tool never
keeps behind your back.

## 6. Watch one edit all the way through

You select a phrase on a slide and open the link panel. You paste a URL,
then notice it's the wrong one, the staging site, so you start editing it.
Halfway through, you change your mind about the whole thing and press
Escape. The panel closes, the phrase is plain text again, and a note says
*Changes discarded*.

A second later you realize the link was right after all. You press Undo,
and the link is back, the half-fixed URL included, exactly as you left
it. Then you open the panel again, finish the fix, and press Done.

Nothing in that story asked you a question. Nothing in it was lost.

## 7. What Undo has to promise for any of this to hold

A philosophy built on Undo is only as good as the Undo underneath it. In
Lattice that's **Filo**, the thread of Undo that runs through a document.
Any tool that wants to work this way needs the same four promises from its
own:

- **It remembers long enough.** If Undo forgets what you did when the tab
  closes, every bold click was a bet, and people stop betting.
- **It covers only your own work.** Canceling takes back what you did in
  that panel, never a collaborator's edit or a suggestion that landed
  while you were busy.
- **A cancel is a step like any other.** Undo can take it back, and an
  empty cancel records nothing.
- **It's easy to find.** An Undo you can't see might as well not exist, so
  the note that offers it is announced to screen readers, and focus
  returns to where you were.

## 8. Where Undo runs out, ask

Some things can't come back, and pretending otherwise is the one dishonest
move this philosophy could make. A message that's been sent has been read.
A payment has moved. A file deleted from someone else's shared folder is
gone from their screen, whatever your history says. A job that took an hour to run can't be taken back in a second either.

Those are the moments that deserve a question, and a good one: what will
happen, to whom, and a button that names it. Because the tool asks so
rarely, people actually read it.

Undo is a promise. Where you can't keep it, say so.

## 9. The painter's mistake is still on the canvas

The painters who left pentimenti weren't careless. They were confident enough to try
a stroke, look at it, and paint over it, knowing the canvas would hold. A
good tool gives people that same confidence. Every mark can be taken back,
so the tool acts first, asks only when it cannot, and doesn't throw your
work away when you cancel.

---

**Sources.** Aza Raskin, [Never use a warning when you mean undo](https://alistapart.com/article/neveruseawarning/).
Apple Human Interface Guidelines: [Undo and redo](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo),
[Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts),
[Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers).
Material Design 3: [Snackbars](https://m3.material.io/components/snackbar/guidelines).
Nielsen Norman Group: [Confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/).

**In Lattice.** [Lattice Studio](/studio/) is adopting Pentimento. The
binding rules for anyone building a Lattice surface live in
[`design/editorial.md`](https://github.com/Laticent/lattice/blob/main/design/editorial.md).
The convictions behind the rest of Lattice are on [Principles](/principles/).
