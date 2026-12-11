---
title: Privacy
description: Who can see what when you use Lattice. This page covers the site's analytics, and Live sessions in the Studio, where other people can see your IP address.
---

This page says who can see what when you use Lattice. It covers the site's **analytics**, and
**Live sessions** in the Studio, where your device talks to other people's devices. The last
section lists where each answer comes from.

## Analytics: what Google sees

This site uses **Google Analytics** to count visits, in a mode that sets **no cookies**. In our
tests it stored nothing on your device. Every page loads it, the Studio and the Playground included.

**Why we use it:** to learn which pages people read, which features they open, and where they
leave, so we know what to fix and what to build next. We don't use it to show you ads, and we
don't sell what it collects.

**Google sees:** the address and title of the page you opened, without anything after a `#`; the
page you came from; how far you scroll; the address of a link you follow to another site; and what
any website sees on a visit: your IP address, your browser and your screen size. When you return
to the Studio from signing in to OpenRouter, the address carries a one-time sign-in code, so that
page sends Google nothing, and neither does the next page while its link still shows the code.
The links that send feedback or a crash report to GitHub carry what you typed, so a click on them
is never reported to Google.

**We don't send Google your decks.** Analytics counts page views and the events above, and your
decks stay in your browser. Google's script does run on every page, the Studio included, so we
trust Google's code the way any site that uses it does.

**Nothing is shared for advertising.** Ad storage and ad personalization are switched off, and no
cookie links one visit to the next.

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

## Where this comes from

- The analytics tag and its settings: `docs/src/lib/analytics.es5.js` and
  `docs/src/plugins/analytics.mjs`; the Google hosts the site may contact: `docs/scripts/csp.mjs`
  (`TAG_ORIGINS`).

- The wording on the Live start card and the lobby, which link here:
  `docs/src/components/studio/live/LivePanel.tsx` and `LiveLobby.tsx`.
- The connection itself: `docs/src/lib/tavola/adapters/trystero.ts` (Trystero over Nostr relays),
  and `docs/src/components/studio/live/live-ice.ts`, which lists no TURN server.
- The design and its review: `engineering/decisions/2026-10-06-studio-live-collaboration.md`, §12.
