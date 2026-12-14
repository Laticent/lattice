---
title: Pentimento
description: A philosophy of interaction for any tool. Every mark can be taken back, so the tool acts first and asks only when it cannot.
---

Every mark can be taken back, so the tool acts first and asks only when
it cannot. That one line decides what a button says, what Escape does,
when a dialog appears, and how deletes and suggestions behave. It isn't
a rule for one app. It holds for any tool people make things in.

## The word

*Pentimento* is Italian, from *pentirsi*, "to change one's mind." In a
painting, it's an earlier stroke the artist painted over. Look closely
at an old canvas and you can sometimes still see it underneath: an arm
that was raised, then lowered; a head turned the other way. The painter
changed course without starting again, and the picture kept the history.

That's the whole idea. A good tool lets you work the way a painter does
— boldly, because nothing you do is final until you say so. Pentimento
sits beside **Filo**, the thread of Undo that runs through everything
you do in a document. Filo is what makes the promise true. Because it
can walk back any mark in the document, the tool has no reason to stop
and ask.

## 1. Ask one question

Most software interrupts you out of nervousness. *Are you sure?* it asks,
about something you just decided, and you click Yes without reading,
because you were sure. You've learned to click through, and so has
everyone. The warning protects no one.

So ask a different question, of every moment where a tool might
interrupt someone: **can Undo take this back?**

If it can, act now and let Undo be the safety net. If it can't, or the
act touches other people, that is the one place a question earns its
cost. Everything else on this page follows from that.

## 2. There are four kinds of action

Every action a tool offers falls into one of four kinds. Name the kind
and you've named the buttons, and for a panel, what closing it does.

**Live — *Tratto*, the stroke.** The change lands as you make it, the way
a brushstroke lands on the canvas. There's no Save, because there's
nothing to save: Undo already holds it. When you're finished, **Done**
closes the panel, and Escape, Back or a tap outside close it the same
way, keeping what you did. Undo and Reset are there if you change your
mind. Most edits should be live.

**Staged — *Vernice*, the varnish.** Varnish seals a painting, and it goes
on once, at the end. A staged edit is for the rare place Undo can't
reach: a record stored outside the document, a key, an account value.
You fill it in, then commit once, with **Save** or with the verb that
names the result, such as **Download PDF**. Close it with no changes and
it simply closes. Close it with changes and it asks first: *Discard
changes?*

**Proposal.** Someone else suggests the change, often an AI. It waits
for you, and you **Apply** or **Discard** it. Once applied, it's an
ordinary mark like any other, so Undo takes it back.

**Delete.** The thing goes at once, and a toast says what went, with an
**Undo** button. The tool keeps the data while Undo can still reach it.
Only when a delete truly can't come back does it ask first — in one
dialog, with a button that names the act. *Delete deck*, not OK. Typing
a name to confirm is reserved for the rare act that wipes everything.

## 3. It makes four promises

Strip the kinds down and four promises are left.

1. **Act, then offer Undo.** If Undo can take it back, don't ask and
   don't stage.
2. **No gesture loses work without asking.** Escape, Back and a tap
   outside keep a live edit — except Escape in a field you're typing in,
   which puts the old text back. Before any of them drop a staged edit,
   they ask.
3. **A button says what it does.** It carries the verb, never OK.
4. **Friction is earned.** Only an act that can't come back, or that
   touches other people, gets a question.

Keep those four and people stop bracing. They try things, because
trying costs nothing.

## 4. Escape means two things, and only two

Escape is the most overloaded key on the keyboard. In one app it saves;
in the next it throws your work away; in a third it does nothing at all.
So people stop pressing it, and the key goes to waste. Pentimento gives
it two meanings.

**In a field you're typing in,** Escape puts the old text back. You
started typing, thought better of it, and want the field as it was.

**Anywhere else,** Escape closes. A live edit keeps your changes, the
same as Done. A staged edit with changes asks first.

Back and a tap outside follow the second rule. That's all of it — two
rules, and the key becomes safe to press again.

## 5. Some words never appear

The words on a button are the last thing a person reads before they act.
Some words say nothing, so they never appear.

**OK** and **Yes** don't say what happens; name the act instead. **Are you
sure?** is either unneeded, because Undo can take it back, or too vague,
because it doesn't say what will be lost. **Confirm** on its own leaves
open what is being confirmed. **Bring back** and **Restore** for the last change are
just Undo wearing a costume. And **Close** on anything that edits is
**Done**, because the person did something and the word should say so.

## Where it comes from

None of this is new. Good tools have been circling it for decades;
Pentimento gathers what they already do into one rule.

- Aza Raskin made the case in
  [Never use a warning when you mean undo](https://alistapart.com/article/neveruseawarning/):
  people learn to click through warnings, so a warning protects no one.
  Undo does.
- Apple's Human Interface Guidelines on
  [Undo and redo](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo),
  [Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts),
  [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets) and
  [Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers):
  a button names its action, and a popover keeps its changes when you
  tap outside.
- Material Design 3 on [Dialogs](https://m3.material.io/components/dialogs/guidelines)
  and [Snackbars](https://m3.material.io/components/snackbar/guidelines):
  a delete shows a snackbar with Undo instead of a dialog.
- Nielsen Norman Group on
  [Confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/):
  ask rarely, and only for consequences people can't reverse.

## How Lattice practices it

[Lattice Studio](/studio/) is built on Pentimento. The editor applies
changes as you make them, Filo keeps every step, and a question appears
only where Undo can't reach. Where the Studio still falls short, we fix
the Studio, not the rule.

If you're building a Lattice surface, the binding contract, the button
rule and the Escape rules, lives in
[`design/editorial.md`](https://github.com/Laticent/lattice/blob/main/design/editorial.md).
This page explains why; that file is what a change is checked against.
The convictions behind the rest of Lattice are on [Principles](/principles/).
