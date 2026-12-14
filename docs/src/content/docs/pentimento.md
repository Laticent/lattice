---
title: Pentimento
description: A philosophy of interaction for any tool. Every mark can be taken back, so the tool acts first and asks only when it cannot.
---

**Every mark can be taken back, so the tool acts first and asks only when it cannot.**

That one line decides what a button says, what Escape does, when a dialog
appears, and how deletes, suggestions and settings behave. It holds for any
tool people make things in, not only Lattice.

*Pentimento* is Italian, from *pentirsi*, "to change one's mind." In painting,
a pentimento is an earlier stroke the artist painted over. Sometimes you can
still see it beneath the finished picture. The painter changed course without
starting again, and the canvas kept the history. A good tool lets people work
the same way.

It sits beside **Filo**, the thread of Undo. Filo is what makes the promise
true: because it can walk back any mark in the document, the tool has no
reason to stop and ask there.

## One question

Ask it of every moment where a tool might interrupt someone:

> **Can Undo take this back?**

If the answer is yes, act now and let Undo be the safety net. If the answer
is no, or the act touches other people, that is the one place a question
earns its cost.

## Four kinds of action

Every action is one of four kinds. The kind sets the buttons, and for a panel, what closing does.

### Live: *Tratto*, the stroke

**When:** Undo can take it back. **Buttons:** Done, Undo, Reset.

The change applies as you make it, and there is no Save. When you finish,
Done closes the panel. Escape, Back and a tap outside close it too, and keep
the change. Most edits should be live.

### Staged: *Vernice*, the varnish

**When:** Undo cannot reach where it writes. **Buttons:** Cancel, and Save or the verb.

Varnish seals a painting, and it goes on once, at the end. Use a staged edit
only where Undo cannot reach: a record stored outside the document, a key, an
account value. You fill it in, then commit once with Save or with the verb
that names the result, such as Download PDF. Closing with no changes
closes. Closing with changes asks *Discard changes?* first.

### Proposal

**When:** someone else, such as an AI, suggests it. **Buttons:** Apply, Discard, then Undo.

The tool offers a change, and it stays until you answer. An applied proposal
is then an ordinary mark, so Undo takes it back.

### Delete

**When:** something is removed. **Buttons:** Undo, on the toast.

The item goes at once, and a toast says what went, with an Undo button. Keep
the data while Undo can still reach it, at least until the toast ends. Only when a delete cannot come back does the
tool ask first, in one dialog whose button names the act: Delete deck, not
OK. Keep a typed confirmation for the rare act that wipes everything.

## Four promises

1. **Act, then offer Undo.** If Undo can take it back, don't ask and don't stage.
2. **No gesture loses work without asking.** Escape, Back and a tap outside
   keep a live edit, except that Escape in a field you are typing in puts
   the old text back. Before they drop a staged edit, they ask.
3. **A button says what it does.** It carries the verb, never OK.
4. **Friction is earned.** Only an act that cannot come back, or that
   touches other people, gets a question.

## Two Escape rules

- **In a field you are typing in,** Escape puts the old text back.
- **Anywhere else,** Escape closes. A live edit keeps your changes, the
  same as Done. A staged edit with changes asks first.

Back and a tap outside follow the second rule. In a staged form with
changes, all three ask before they discard.

## Words we never use

- **OK** and **Yes**: they say nothing about what happens. Name the act.
- **Are you sure?** and **Sure?**: if Undo can take it back, don't ask. If it
  can't, say what will be lost.
- **Confirm** on its own: confirm what? Use the verb.
- **Bring back** or **Restore** for the last change: that is **Undo**.
- **Close** on anything that edits: that is **Done**.

## Where it comes from

None of this is new. Pentimento gathers what good tools already do and
makes it one rule.

- Aza Raskin, [Never use a warning when you mean undo](https://alistapart.com/article/neveruseawarning/):
  people learn to click through warnings, so a warning protects no one. Undo does.
- Apple Human Interface Guidelines on [Undo and redo](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo),
  [Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts),
  [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets) and
  [Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers):
  a button names its action, and a popover keeps its changes when you tap outside.
- Material Design 3 on [Dialogs](https://m3.material.io/components/dialogs/guidelines)
  and [Snackbars](https://m3.material.io/components/snackbar/guidelines): a delete
  shows a snackbar with Undo instead of a dialog.
- Nielsen Norman Group, [Confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/):
  ask rarely, and only for consequences people can't reverse.

## How Lattice practices it

[Lattice Studio](/studio/) follows Pentimento: the editor applies changes as
you make them, Filo keeps every step, and a question appears only where Undo
cannot reach. Where the Studio still falls short, we fix the Studio, not the rule.

The binding contract for anyone building a Lattice surface, the button rule
and the Escape rules, lives in
[`design/editorial.md`](https://github.com/Laticent/lattice/blob/main/design/editorial.md).
This page explains the why; that file is the rule a change is checked against.
See also [Principles](/principles/).
