---
title: Privacy
description: What leaves your device when you use Feybon, who receives it, and when. Feybon runs no server that sees your decks.
---

Feybon has no server that sees your decks. This table lists
everything that sends something out, and when.

| Feature | What leaves your device | Who gets it |
|---|---|---|
| Opening a page on feybon.com or feybon.studio | The page's address and the page you came from, your browser and system versions, and how fast the page loaded | Cloudflare Web Analytics, which counts visits without a cookie |
| The email form on the feybon.com home page | The email address you type, when you send the form | Buttondown, the service that keeps our email list |
| Live session | Your IP address, then your edits | The others in the session; public servers see only your IP |
| Google Drive (not offered yet) | Files Feybon creates there | Google |
| Cloud AI or voice | The text it works on, and any slide or photo it looks at | The provider you chose |
| AI and voice price lists | A request with no key and no deck in it | OpenRouter, whichever provider you use |
| On-device AI or voice | Only a download request | jsDelivr, Hugging Face, GitHub |
| A web picture in a deck | One request for the picture, when you import it | The site that hosts it |
| A video in a deck | A request for the player, when you play it | YouTube, Vimeo, Instagram or TikTok |
| Crash report or feedback | The report, and the error log if you attach it | GitHub, as soon as you click to open the issue |
| Gift link | Nothing | No one |
| Feybon Studio Desktop (not released yet) | An update check at each launch | GitHub |

Everything else (writing, rendering, exporting) happens on your device and sends nothing.

## Page counts

feybon.com and feybon.studio count visits with Cloudflare Web Analytics, so we can see which pages
people read. It sets no cookie and stores nothing in your browser.

- **What Cloudflare gets:** the address of the page you opened and of the page you came from, each
  cut at the first `?` or `#`; your browser, its version and your system's version; how fast the
  page loaded, and how much memory it used. To say what was slow, it also gets the full address of the page's largest picture and
  the names of the page parts behind the slowest paint, shift and tap. Your IP address reaches
  Cloudflare with the request, as it does any server.
- **What it never gets:** your decks, your keys or anything you type. The Studio keeps them out of
  page addresses: the open deck's id goes after a `?`, and a gift key or a live link after a `#`.
  Slides draw inside frames, which the counter does not measure.
- **Where it does not run:** Feybon Studio Desktop, the command line, automated browsers, and any copy
  of the site served from another address.

## The email list

The form at the foot of the [feybon.com](https://feybon.com/) home page is for news about Feybon: releases
and new features. Feybon Studio Desktop comes first.

- **What it sends:** the email address you type and a marker that says it came from a form on a website.
  Nothing about your decks. It goes when you send the form, not while you type.
- **Who gets it:** [Buttondown](https://buttondown.com), the service that keeps our email list. Your
  browser sends the form straight there and opens Buttondown's page in a new tab. As with any site you
  open, Buttondown also sees your IP address, your browser's version and that you came from feybon.com.
- **What happens next:** Buttondown emails you to confirm the address.
- **What our emails may record:** Buttondown can record that you opened an email and which links you
  clicked, each tied to your address. Both are off until the owner of a list turns them on
  ([opens](https://docs.buttondown.com/open-tracking), [clicks](https://docs.buttondown.com/click-tracking)),
  so assume they may be on.
- **What this site keeps:** nothing. No Feybon server receives the address, and the page does not save it.

Buttondown handles the address under its own [privacy policy](https://buttondown.com/legal/privacy).

## Live sessions: who sees your IP address

A Live session lets up to four people edit one deck together. Each browser connects straight to the
others, with no Feybon server in between.

- **Everyone in the session sees your IP address.** That starts as soon as a guest opens the invite
  link, before they ask to join and before the host lets them in. A host's address is visible to
  anyone who opens the invite link; a guest's is visible to everyone already in the session.
- **Public servers help browsers find each other.** STUN servers (Google and Cloudflare) and
  independent relays see your IP address. The browsers ask the STUN servers once a guest opens the
  link; a host alone in a session asks only the relays. The relays pass only messages encrypted with the session's
  secret, so they cannot read them.
- **Your edits, chat and deck go browser to browser.** No server sees them. If your network blocks
  direct connections, the session does not connect; it never falls back to a server that would.

**What you can do:** share an invite link only with people you would give your IP address to. If
your IP address must stay private, use a VPN, or stay out of Live sessions.

## Google Drive: what Feybon keeps

**Drive sync is not offered yet.** It is still being tested, so it is off for everyone and the
Studio offers no way to connect it. This section says what will happen once it is on and you
connect Drive from the Library. Your browser will talk to Google directly.

- **Feybon sees only the files it creates in your Drive.** It cannot list, open or change anything
  else there.
- **This browser keeps** your name, a small copy of your profile photo, your Drive account id, your
  email address (only so Google picks the same account next time; never shown or put in a file) and
  when you last signed in. Your Google sign-in is held in memory only and lasts about an hour.
- **Google's photo server** will get one request for your photo when you connect, without your
  sign-in. After that, Feybon shows the copy it keeps here.
- **Your photo stays on this device.** Your name fills in the "Your name" field for Live sessions,
  and you can change it there.
- **Your name can go into a deck.** It is offered in a deck's **Settings ▸ General ▸ Author** field
  when that field is empty, and goes in only if you press Enter. It then travels with the deck, and
  every export carries it in the file's details. Disconnect does not remove it; clear the field.
- **Backups you download** never include your sign-in, name, photo or email address.

After 7 days without using Drive, or when you choose Disconnect in the Library's account menu, this
browser forgets all of it. Disconnect also cancels Feybon's access to that Google account, on every
device. Your decks and files stay where they are.

## Cloud AI: where your deck goes

Cloud AI is off until you connect a provider. Your browser then sends each request straight to the
provider you chose: [OpenRouter](https://openrouter.ai) by default, or OpenAI, Gemini or Anthropic
if you paste a key from one of them. No Feybon server sits in between.

A request carries your message and the slides it works on. When the assistant looks at a slide or a
photo, it sends that slide or photo as a picture too. The provider sees all of it, your IP address
and your key, under its own privacy terms. The key also goes to that provider when you paste it,
so the Studio can check it, and, with OpenAI, Gemini or Anthropic, when the Studio lists their
models. With an OpenRouter key, the Studio also asks OpenRouter what that key has spent and what
credit is left, so the chat can show it.

Feybon has no account of its own: "Connect" signs you in to your own OpenRouter account.

**OpenRouter's public price lists.** The Studio fetches them so it can show what a request costs,
with no key and no deck in the request; OpenRouter sees your IP address. The chat list is fetched
at most once a day, after you connect any cloud provider. The voice list is fetched when you use or
set up voice (starting read-aloud, opening the voice settings, a narrated export), even if you use
only the on-device voice.

## Your keys

A key you connect or paste stays in this browser, encrypted on disk. It never goes into a deck, a
share link or a backup. Clearing this site's data in your browser removes it, and you connect again.

A gift link carries a spend-capped key after the `#` in the link, a part browsers never send to a
server. The gift page saves the key in this browser and clears it from the address bar. Anyone with
the link can spend the key up to its cap, so treat the link like cash.

## Downloads and the offline copy

**AI on your device downloads its model the first time.** The code comes from
[jsDelivr](https://www.jsdelivr.com), the model files from [Hugging Face](https://huggingface.co),
and one engine's library from GitHub. The on-device voice loads the same way. Those servers see
your IP address and which file was asked for. Your text never leaves your device.

**The site keeps a copy of itself on this device,** so it works offline once you have opened it
online. The copy holds the pages you opened and the site's code, styles and fonts, plus any model you
downloaded. It holds none of your decks and no sign-in address. Clearing this site's data removes it.

## The error log

The Studio's error log is off until you turn it on (Settings, Advanced, Error log); it stays in this browser for seven days and is never sent, and **Copy log** puts it on your clipboard so you choose where it goes. The feedback popup's **Attach the error log** is off by default; ticking it shows you the whole log. The report and any attached log travel in the link that opens a
new GitHub issue, so GitHub receives them when you click, before you choose to post. If you are
signed in to GitHub, it is your account that posts.

## Where this comes from

- The email form: `WaitlistForm` in `docs/src/components/landing/sections.tsx`.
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
- The AI providers: `docs/src/components/studio/ai/mastro-model.js` (OpenRouter and the on-device
  models) and `docs/src/components/studio/ai/direct-providers.js` (OpenAI, Gemini and Anthropic).
- Keys: `docs/src/lib/openrouter-key.js`, and
  `engineering/decisions/2026-11-06-studio-byok-key-lifecycle.md`, §4, §8 and §9.
- Gift links: `lib/core/gift-link.mjs` and `docs/src/pages/gift.astro`, and
  `engineering/decisions/2026-11-06-gift-link-cli.md`.
- The CDN downloads: the list of reviewed runtimes in `docs/scripts/csp.mjs` (`IMPORTED_RUNTIMES`),
  and `docs/src/playground/voice-model.js`.
- The offline cache: `docs/public/sw.js`, and `engineering/decisions/2026-07-02-docs-pwa.md`.
- Every outside site the website's code can call, with the reason for each:
  `ORIGIN_DIRECTIVES` in `docs/scripts/csp.mjs`. Video players: `docs/src/playground/video-overlay.js`.
  Web pictures, blocked until you import them: `docs/src/components/studio/WebImagesNotice.tsx` and
  `web-image-import.ts`.
- Pictures sent to the AI: `imageTurn` in `docs/src/components/studio/mastro-agent.ts`. The price lists:
  `docs/src/components/studio/ai/mastro-model.js` (chat) and `docs/src/playground/voice-model.js` (voice). The issue link: `docs/src/lib/feedback-issue.ts`.
- Crash reports: `docs/src/components/studio/CrashReportSheet.tsx`. Feedback and the error log:
  `docs/src/components/site/FeedbackSheet.tsx` and `FeedbackAttachLog.tsx`.
- Page counts: `docs/scripts/web-analytics.mjs` (which addresses start the counter, and with what settings), the
  allowance `BEACONS` in `docs/scripts/csp.mjs`, and `engineering/decisions/2026-12-26-web-analytics.md`.
- The desktop update check: `docs/src/lib/desktop-update.js` and the `updater` plugin in
  `desktop/src-tauri/tauri.conf.json`.
