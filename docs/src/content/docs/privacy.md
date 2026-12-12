---
title: Privacy
description: Who can see what when you use Lattice. This page covers Live sessions, Google Drive, the AI features and your keys, gift links, downloads from third-party CDNs, and what the installed site keeps on disk.
---

This page says who can see what when you use Lattice. It covers **Live sessions** in the Studio,
where your device talks to other people's devices; **Google Drive**, where your browser talks to
Google; the **AI features** and **where your keys are kept**; **gift links**; **downloads from
third-party CDNs**; and **what the site keeps on disk**. Lattice runs no server in any of them. The
last section lists where each answer comes from.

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

Connecting Google Drive is something you choose, from the Library. Until you do, nothing in this
section happens. Lattice has no server here either: your browser talks to Google directly.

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
in a Live session only if you leave it in that field, as it always has. Your photo stays on this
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

## AI features: where your deck goes

Cloud AI is off until you connect a provider. Until you do, nothing in this section happens. AI
that runs on your device sends nothing anywhere; see the CDN section below for what it downloads.

**Your browser sends the request straight to the provider you chose.** That is
[OpenRouter](https://openrouter.ai) by default, or OpenAI, Gemini or Anthropic if you paste a key
from one of them. No Lattice server sits in between. A request carries what the feature needs to
answer: your message, and the deck or the slides it works on. The provider sees that text, your IP
address and your key, under its own privacy terms.

**Sign in, or paste a key.** "Connect" signs you in to your own OpenRouter account, which hands the
Studio a key. Lattice has no account of its own.

## Where your keys are kept

A key you connect or paste stays **in this browser, on this device**. It is never put in a deck, a
share link or a backup.

- **On disk, it is encrypted.** The browser's storage holds the key sealed with AES-GCM, under a
  second key the browser keeps and will not hand out. Someone who copies your browser profile's
  files gets a sealed value they cannot open.
- **A page on this site can still use it.** Code running on the site can ask the browser to open
  the key, as the Studio does. A shared deck's markup passes through a sanitizer, so it cannot run
  code there, and plugins run in a sandbox that cannot reach the key.
- **Clearing the site's data removes it.** You then connect again.

## Gift links

A gift link gives you a spend-capped OpenRouter key, carried whole in the part of the link after the
`#`. Browsers never send that part to a server, so no server sees the key while the link opens.

When the gift page opens, it takes the key out of the address bar at once, so the history list, a
screenshot or a shared tab never shows it. Then it saves the key like any other, encrypted in this
browser. Anyone who has the link can use the key until its cap runs out, so treat the link like
cash. A PIN-locked link stops someone who only saw the QR code; the spending cap is the real limit.

## Downloads from third-party CDNs

Some features download their code and model files only when you use them:

- **AI models that run on your device** load their code from [jsDelivr](https://www.jsdelivr.com)
  and their model files from [Hugging Face](https://huggingface.co); one engine also fetches a
  compiled library from GitHub.
- **The read-aloud voice** loads the same way.

Each of those servers sees your IP address and which file was asked for. None of them sees your
deck: the model runs on your device, and your text never leaves it.

## What the installed site keeps on disk

The site keeps working offline once you have opened it online, because a service worker keeps
copies of the pages you opened, and of the site's code, styles and fonts, on this device. The
browser also keeps the files of any on-device AI model you downloaded, so it does not fetch them
again.

The service worker does not keep the address a sign-in returns to, or any other address with a
query string, and it skips PDFs, slide files and zip files. Your decks are not part of this cache; the Studio keeps them in this
browser's own storage. Clearing the site's data in your browser removes all of it.

## Where this comes from

- The wording on the Live start card and the lobby, which link here:
  `docs/src/components/studio/live/LivePanel.tsx` and `LiveLobby.tsx`.
- The connection itself: `docs/src/lib/tavola/adapters/trystero.ts` (Trystero over Nostr relays),
  and `docs/src/components/studio/live/live-ice.ts`, which lists no TURN server.
- The design and its review: `engineering/decisions/2026-10-06-studio-live-collaboration.md`, §12.
- Google Drive: the sign-in and the token worker, `docs/src/lib/drive-auth/` (`token-core.ts` makes
  every Drive call, and `account-store.ts` is everything kept in this browser), and the account
  button, `docs/src/components/studio/AccountChip.tsx`.
- The Drive design and its owner rulings:
  `engineering/decisions/2026-11-22-local-first-drive-storage.md`, §4, §9 and §11.
- The AI providers: `docs/src/components/studio/ai/mastro-model.js` (OpenRouter and the on-device
  models) and `docs/src/components/studio/ai/direct-providers.js` (OpenAI, Gemini and Anthropic).
- Keys: `docs/src/lib/openrouter-key.js`, and
  `engineering/decisions/2026-11-06-studio-byok-key-lifecycle.md`, §4, §8 and §9.
- Gift links: `lib/core/gift-link.mjs` and `docs/src/pages/gift.astro`, and
  `engineering/decisions/2026-11-06-gift-link-cli.md`.
- The CDN downloads: the list of reviewed runtimes in `docs/scripts/csp.mjs` (`IMPORTED_RUNTIMES`),
  and `docs/src/playground/voice-model.js`.
- The offline cache: `docs/public/sw.js`, and `engineering/decisions/2026-07-02-docs-pwa.md`.
