---
title: Privacy
description: Who can see what when you use Lattice — Live sessions in the Studio and who sees your IP address there, and what Lattice would keep from Google Drive. Drive sync is still being tested and is off for everyone.
---

This page says who can see what when you use Lattice. It covers **Live sessions** in the Studio,
where your device talks to other people's devices, and **Google Drive**, where your browser would
talk to Google. Drive sync is not available yet. The last section lists where each answer comes from.

## Live sessions: who sees your IP address

A Live session lets up to four people edit one deck together. It has no Lattice server in the
middle: each browser connects straight to the others. Here is what that exposes.

**Everyone in the session sees your IP address.** A direct connection hands each browser the
other's address. That starts **when a guest knocks**, before the host lets them in, so:

- as a **host**, anyone who knocks using your invite link can see your IP address, even if you
  never admit them;
- as a **guest**, the host and everyone already in the session can see yours, even while you wait
  in the lobby.

**Some public servers see it too, but not your deck.** Browsers need help to find each other, and
that help comes from public servers that Lattice does not run:

- **STUN servers, run by Google and Cloudflare.** Each browser asks one what its public address
  is. The server sees your IP address and nothing else.
- **Relays, run by independent operators.** They pass the first "here is how to reach me"
  messages between browsers. Those messages are encrypted with the session's secret, which is part
  of the invite link, so a relay sees your IP address but cannot read them.

Your edits, carets, chat and the deck itself go **browser to browser** once you are connected. No
server sees them: not Lattice's, and not the ones above.

**No backup server carries your session.** Some apps fall back to a server that passes everything
through (TURN) when two browsers cannot reach each other directly. The Studio has none. On a network
that blocks direct connections, the session won't connect; the Studio never sends your deck through
someone else's server instead.

### What you can do

- Share an invite link only with people you would give your IP address to. The link holds the
  session's secret, so anyone who has it can knock.
- If your IP address must stay private, use a VPN, or stay out of Live sessions.

## Google Drive: what Lattice keeps

**Drive sync is not offered yet.** It is still being tested, so it is off for everyone and the
Studio offers no way to connect it. This section describes what will happen once it is on and you
connect Drive from the Library. Lattice has no server here either: your browser talks to Google directly.

**Lattice sees only the files it creates in your Drive.** Google calls this access `drive.file`.
Lattice cannot list, open or change anything else in your Drive.

**What Lattice keeps, and where:**

| What | Where it is kept | For how long |
|---|---|---|
| Your name, as your Google account shows it | This browser's storage, on this device | Until you disconnect |
| A small copy of your Google profile photo | This browser's storage, on this device | Until you disconnect |
| Your account's Drive id, so Lattice can tell your account from another | This browser's storage, on this device | Until you disconnect |
| Your Google email address, only so Google picks the same account when you sign in again | This browser's storage, on this device. Never shown, and never put in a file | Until you disconnect |
| When you last signed in | This browser's storage, on this device | Until you disconnect |
| Your sign-in (Google's access token) | The Studio tab's memory, held by a separate background worker. Never saved | About an hour, or until you disconnect or close the tab |

If you don't use Google Drive in Lattice for 7 days, this browser forgets all of the above, as if you
had disconnected. Connecting again asks Google from the start.

**When the sign-in runs out.** Google's sign-in lasts about an hour. When it runs out, sync pauses:
the account button reads "Sync paused · tap to resume", and nothing pops up on its own. Tap the
button, or use any Drive action, and Google's window opens and closes by itself. Your work saves on
this device the whole time.

Your name shows on the Library's account button. It also fills in the "Your name" field when you
start or join a Live session, and you can change it there. Lattice keeps a name you type there, but
not your account's own name, so Disconnect leaves no copy of it. Lattice sends your name to the other people
in a Live session only if you leave it in that field, as it always has. Your name is also offered in a deck's **Settings ▸ General ▸ Author** field when that field is empty. It goes
into the deck only if you press Enter to keep it. Once it is there it is part of the deck: it travels with the deck
wherever the deck goes, and every export carries it in the file's details (a PDF's Author, a web page's author tag).
Disconnect does not remove it; clear the field to take it out. Your photo stays on this
device: Lattice shows it on the account button and its menu, and nowhere else.

**Who sees what:**

- **Google** sees that you signed in to Lattice, and each request Lattice makes to your Drive, as it
  does for any app you connect.
- **Google's photo server** gets one request for your photo when you connect (or switch accounts),
  without your sign-in. After that, Lattice shows the copy it keeps here.
- **Lattice** sees nothing: there is no Lattice server in the way.
- **Backups** you download from the Studio do not include your sign-in, your name, your photo or
  your email address.

**Disconnecting.** Disconnect, in the Library's account menu, tells Google to cancel the sign-in and
deletes your name, photo, email address and Drive id from this browser. Your decks and files stay where they are.
Google ends Lattice's access to that account, so a sign-in on your other devices ends too. If Lattice
can't reach Google at that moment, it says so, and the sign-in ends on its own within the hour.
You can also remove Lattice from your Google Account's list of connected apps; the Studio then asks
you to reconnect, and your local work carries on.

## The error log

The Studio's error log is off until you turn it on (Settings, Advanced, Error log); it stays in this browser for seven days and is never sent, and **Copy log** puts it on your clipboard so you choose where it goes. The feedback popup's **Attach the error log** is off by default; ticking it shows you the whole log, and it travels only in the GitHub issue you post yourself.

## Where this comes from

- The wording on the Live start card and the lobby, which link here:
  `docs/src/components/studio/live/LivePanel.tsx` and `LiveLobby.tsx`.
- The connection itself: `docs/src/lib/tavola/adapters/trystero.ts` (Trystero over Nostr relays),
  `docs/src/components/studio/live/live-relays.js`, the five public relays it uses, and `docs/src/components/studio/live/live-ice.ts`, which lists no TURN server.
- The design and its review: `engineering/decisions/2026-10-06-studio-live-collaboration.md`, §12.
- Google Drive: the sign-in and the token worker, `docs/src/lib/drive-auth/` (`token-core.ts` makes
  every Drive call, and `account-store.ts` is everything kept in this browser), and the account
  button, `docs/src/components/studio/AccountChip.tsx`.
- The Drive design and its owner rulings:
  `engineering/decisions/2026-11-22-local-first-drive-storage.md`, §4, §9 and §11.
