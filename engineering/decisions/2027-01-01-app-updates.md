---
status: proposed
summary: Feybon updates when it is opened after a real rest, never while it is open; first the Studio needs releases of its own, then a saved page per release decides the version
---

# App updates: which version runs, and when it changes

**Status:** proposed, to build after 1.0.0. §1 is the page for the owner; the rest is for whoever builds it. Facts
about our code were read on `main` at `96eab81` (2027-01-01). Three reviewers attacked the first draft; §11 says what
they changed.

## 1. For the owner

**The rule.** Feybon never changes while it is open. It fetches a new version in the background and changes over when
you open it, if nobody has worked in it for 8 hours and nobody has presented or been in a live session for 48 hours.
It tells you one opening ahead. If the moment is wrong, it waits and asks the same question at the next opening.

| What is happening | What you see |
|---|---|
| A new version has been fetched | In a quiet moment, one small line: "Feybon 1.0.1 opens after your next long break. What's new / Hold" |
| The next opening, after a night's rest | The new version, and one line: "Updated to 1.0.1. What's new / Go back". "Go back" is missing in the rare case that the older version could no longer read your decks |
| You open it again after lunch | The version you had this morning |
| You type, chat, export, record or read a deck | No change. At most one small line, after five quiet minutes |
| You present, rehearse, or are in a live session | Nothing, and no change for 48 hours after |
| A conference | No change from your first talk until 48 hours after the last. For the first talk, press "Hold" |
| You want peace for a while | Settings, "Hold updates": a day, a week, or until a date, 30 days at most |
| Two tabs are open | Both stay on one version until all are closed |
| Your phone ended Feybon behind your back after a minute | The same version |
| You never close Feybon | After a week, in a quiet moment: "Feybon 1.0.1 is ready. Update now / Later". With several tabs open it asks you to close the others first |
| You turned automatic updates off | That same note, at the pace you chose: daily, weekly or monthly. It never changes without a yes |
| You are offline, or the download stopped halfway | The version you have. The download carries on later |
| The device is nearly full | The version you have. Settings says there is no room for the update |
| The new version does not start | After 15 seconds, a button: "Open the previous version" |
| We withdraw a bad version | You do not get it, if you had not changed over yet. If you had, you can go back, and a repaired version follows |
| An urgent security fix | It comes at the next opening, without the 8 hours and without the line ahead. Never within 48 hours after a talk, never during a hold, and with automatic updates off it asks |
| A guest joins with a different version | They join. If the two versions cannot talk, Feybon says who must update, with one button |
| The desktop app | The same settings in the same place. No "Go back": you would install the older version by hand |
| A first visit, a private window, or a browser that cleared its storage | The newest version that has been out for a day, or an urgent fix at once |

**What we cannot promise.** No clock can see a talk that is still to come. A person who stops at 10 pm and presents at
9 am has rested for 11 hours, and so has a person who opens Feybon only to present. That is why it tells you ahead,
with "Hold" beside it.

**Your three numbers.**

| Your guess | Advice | Why |
|---|---|---|
| 8 hours without work | Keep | Longer than a lunch, a flight or an evening off. In practice it means "in the morning, at most once a day" |
| 24 hours after presenting | Make it 48 | You finish at 11 am on day one and open Feybon at 1 pm on day two: 26 hours, between two talks |
| One week before the small note | Keep | We found no study. Chrome's reminder for companies also runs over 7 days by default |

**Four decisions for you.** My pick is first in each.

1. **The Studio gets releases.** Today every change we merge goes to feybon.studio at once, about 16 a day. *Only a
   release, with a number and notes, goes to feybon.studio, about once a week; everything else goes to a test address
   that we use.* This alone ends most of the churn, and everything below rests on it. Or keep publishing every change;
   then there is no "version" to choose. The price: a fix reaches people in days, not minutes.
2. **After presenting.** *48 hours,* or your 24. The price of 48: after a talk, a new version comes a day later.
3. **One opening ahead.** *Show "opens after your next long break / Hold" first*, or change over without a word. The
   price: a person who opens Feybon once a month updates a month later.
4. **Urgent security fixes.** *With automatic updates on, they come at the next opening that is not near a talk or on
   hold, without the 8 hours.* Or they always wait for a yes, as you first said. Feybon opens other people's decks, so
   I would not let a security fix wait for weeks. With automatic updates off it always asks.

## 2. What is true today

- The service worker (the small program a browser keeps for a site, `docs/public/sw.js`) asks the network for the page
  first. It opens the saved Studio when the server stays silent for 5 seconds (#4880). So almost every opening is the
  newest build.
- It takes over at once (`skipWaiting`, `clients.claim`) and stores files as they are used. Two rules delete them:
  when full, files the live site no longer lists (`evictLeftovers`), and, each time a newer engine file is stored, its
  older copies (`sweepEntries`).
- `studio-publish.yml` publishes every matching push to `main`: 12 to 23 a day over six days. A publish removes the
  files of the one before, so a tab left open can ask for a file that is gone. `stale-deploy-recovery.js` then swaps
  the page for the newest build.
- Files under `/_astro/` and `/playground/v/<hash>/` are named by their content, so two versions can sit side by side.
  A few files the Studio reads keep one name forever: `/studio/component-catalog.json`, `/studio/modifier-vocab.json`,
  the voice lessons.
- #4672: on a small device the store goes from 6.7 MiB at the first launch to 17.6 after repeats and 30.5 after an
  update; on a strong one, 12.5, 25 and 39. Under pressure a browser clears everything for the site at once, decks
  included.
- #4693 (open): two tabs of today's Studio on one deck lose or double text in 143 of 200 runs. With that fix, a fixed
  tab beside an old one still does in 38 of 200. So tabs must never mix versions, and #4693 must land first.
- A live session needs the same protocol number on both sides (`PROTOCOL_VERSION`, 2), or the guest is stopped.
- The desktop app has its own version line (0.1.0) and its own copy of the site. It checks once per launch and
  downloads and installs in one step (`desktop/src-tauri/src/lib.rs`). Its updater key is still a placeholder.

## 3. What others do

| Who | What they do | What we take |
|---|---|---|
| [web.dev](https://web.dev/articles/service-worker-lifecycle) | A new worker waits until every tab is closed; a refresh is not enough | All tabs or none |
| [Workbox](https://developer.chrome.com/docs/workbox/handling-service-worker-updates) | When a new worker waits, show a prompt; on yes, switch and reload | The shape of the note |
| [Jake Archibald](https://jakearchibald.com/2020/multiple-versions-same-time/) | Two versions in two tabs share one storage, and that is where sites break | §6 |
| [VS Code](https://code.visualstudio.com/docs/enterprise/updates) | Companies choose automatic, at start, manual or none. Its source has a "restart when idle" option: off by default, macOS only, screen locked | Its idle rule is the nearest to ours |
| [Chrome](https://support.google.com/chrome/answer/95414), [for companies](https://support.google.com/chrome/a/answer/7679871) | Applies on close and reopen. A company can remind people to relaunch, over 7 days by default | Change at an opening |
| [Excalidraw](https://github.com/excalidraw/excalidraw) | Updates by itself, without a question | The opposite choice |
| [tldraw](https://tldraw.dev/reference/sync-core/TLRemoteSyncError) | In a shared room, a client that is too old is told to update | Our live message |
| [Android](https://source.android.com/docs/core/ota/ab) | Keeps the old system beside the new one, and returns to it if the new one fails to start several times | "Open the previous version" |
| [Vercel](https://vercel.com/docs/skew-protection) | Keeps serving an old page its own version's files: 12 hours by default on Pro, a day on Enterprise | Keeping old files, §5 |

We found nothing published by Photopea, Figma, Google Docs or Notion on how they choose the moment. **Nobody we found
looks at whether the person is about to present.** That part is ours, and nobody has tried it for us.

## 4. What each browser can do

| | Chrome, Edge | Firefox | Safari tab, Mac and iPhone | iPhone home-screen app | Desktop app |
|---|---|---|---|---|---|
| Serve a saved version | yes | yes | yes | yes | the version is the app |
| Check while closed | experimental | no | no | no | no |
| Clears storage by itself | under pressure | under pressure | also after 7 days of Safari use without a visit | under pressure; its storage is apart from Safari's | no |
| Replace itself | yes | yes | yes | yes | Windows, macOS, AppImage. A deb or rpm install gets a link |

From documents, not from devices: [WebKit storage](https://webkit.org/blog/14403/updates-to-storage-policy/),
[WebKit's 7 days](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/), [background
sync](https://developer.mozilla.org/en-US/docs/Web/API/Web_Periodic_Background_Synchronization_API),
[Tauri](https://v2.tauri.app/plugin/updater/). §10 lists what to prove on devices.

**No check while closed is fine.** Feybon checks at each opening and every 6 hours while visible. Nothing downloads
while it is closed, so a version is ready only if it had arrived before the last close.

**When storage is cleared, the choices go too:** the hold and "automatic off" are lost, and the newest version opens.
So turning on either one calls `askToKeepStorage` (`storage-durability.ts`), and Settings says so if the browser
refuses.

## 5. Where a version lives

**A version is a release's saved page.** The page names its code by content, so the page alone decides which code
runs. We need four things:

1. **On the server, each release has an address of its own,** `/versions/1.0.1/`, with its page and the few files that
   keep one name. Everything a release can ask for stays reachable for 120 days after the next release replaces it.
   Nothing of a release is ever fetched by a plain path, because that path belongs to the newest.
2. **On the device, one small record** in IndexedDB: `{ current, ready, previous, skip, announced, askedFor,
   automatic, pace, holdUntil, usedAt, stagedAt }`. It changes only inside one read-and-write transaction. **The
   switch is one such write**: a crash leaves the old value or the new one.
3. **The worker answers an opening with `current`'s page.** On the first visit there is no worker yet, so the server
   decides: its `/` is the newest release that has been out for a day (an urgent one at once), and `current` takes
   that page's number. So the rule holds from the first visit, on every device, without a full copy.
4. **Clean-up keeps every file of `current`, `ready` and `previous`.** It replaces both of today's rules, and is the
   rule #4672 asks for. A file is deleted only when no kept release names it and every open page has said which
   version it is.

**A release goes out in two steps.** It is published at `/versions/<number>/` only. A day later a scheduled job moves
`/` to it; an urgent one moves at once. Withdrawing moves `/` back to the release before.

**Ready** means: the new page, its startup files, and the files of the kinds this person used in the last version (the
palette, the fonts, the charts, the export parts) are all stored. That is enough to open and present offline, except a
diagram, which needs the line unless the browser still has its files (§10). The rest comes when needed, as today. The
page downloads while idle, a few files at a time, not on a data saver, and not while presenting or live. The worker
checks that the files are there again at the switch.

**No room:** the partial version is removed, `current` stays, Settings says so. **No record:** the release the
server's `/` gives. **The record cannot be read within a second:** the page of the kept release, never the network's
newest; a copy of the record sits beside the stored pages for this.

**Why not the browser's own waiting worker?** The browser starts it as soon as the last tab closes, and nothing can
say no. So it cannot wait 8 hours, hold, or go back. Here the version is data, and the worker reads it.

**Where old files live.** At one release a week, 120 days is about 17 releases. Each has about 4,000 files, and a big
one adds about 2,500 new ones, so up to about 46,500. Cloudflare Pages allows [100,000 files on paid plans and 20,000
on the free one](https://developers.cloudflare.com/pages/platform/limits/). On a paid plan each publish simply carries
the kept releases' files: first choice. On the free plan that holds about six weeks, so the files go to a storage
bucket with a function in front, which must then repeat our `_headers` rules or diagrams stop drawing. Which plan we
have must be checked. This replaces the options in `2026-09-15-playground-asset-retention.md`.

## 6. The opening, the tabs, and stored data

**The worker decides once per opening:**

1. Is any other Studio page open, a reloading one included? Serve `current`.
2. Is `ready` set and not `skip`, was it `announced` at an earlier opening, and does the test in §7 pass? If not,
   serve `current`. With `automatic` off, `askedFor` must name it too. A yes counts as announced. An urgent release
   needs no announcement.
3. Ask `versions.json` whether `ready` is still good, for at most one second. No answer, or withdrawn: serve
   `current`.
4. Write the record, and serve the new page.

Only step 3 waits, and only when it is about to switch. `announced` is set when the line has really been on screen: at
the first quiet moment (five minutes without a key or pointer, not on stage), or at the start of the next opening. Two
tabs restored together share one answer.

**"Update now"** works only when this is the only tab, so no tab is ever reloaded under someone's hands. It asks
`versions.json`, checks the files, writes the record, and only then reloads. While an export, an import, a recording
or a chat answer runs, the button waits for it. With others open, the note says "Close your other Feybon tabs. The
update comes when you next open it." The yes is remembered (`askedFor`), and that opening skips the 8 hours, not the
48 and not a hold.

**A page brought back from the browser's memory,** or loaded around the worker by a hard reload, compares its own
build tag (#4915, open) with `current`. If they differ it reloads once, before it touches a deck.

**Recovery must change with this.** `stale-deploy-recovery.js` calls a page stale when the live page differs. Here
that is normal, and the script would pull people onto the newest version in the middle of work. It must compare with
`current`'s own page instead, and never swap by itself once a deck is open.

**Stored data.** **A release never makes stored data unreadable to the release before it.** New fields are fine. A
change of format takes two releases: the first learns to read it, the next one writes it. An IndexedDB number is never
raised on a store that holds someone's work, because the older code could then not open it at all. A person can skip
releases, so each release also names the oldest one that can read its data, and "Go back" shows only when `previous`
is that one or newer. `feybon-doc.js` and Drive sync go on refusing newer documents without changing them; the message
becomes "Update Feybon to open this", with the button. Today Drive says "reload", which would not help.

**Live sessions.** A presenter on hold meets guests on the newest release. So a release that changes the protocol also
speaks the previous number, and the number changes at most once in 60 days: never more than two at a time. One number
per room. "Reload to join" becomes "Update and join", or "Ask the host to update". If a session moves to a new host,
only someone who speaks the room's number can take it. **The corrected message should ship early,** because old
versions keep their old words.

**How long is an old version good?** Its files for 120 days after it is replaced. Live sessions for 60. After that
Feybon still opens, edits and exports what it has stored, and says what no longer works and why.

## 7. When someone is working

Because an open Feybon never changes, most work needs no special report. One module, `work-clock`, keeps two times.

- **`usedAt`**: any key, pointer or wheel, and once a minute while a Studio page is visible. So looking counts, and
  typing, chatting or applying a finish count without any feature saying so.
- **`stagedAt`**: written at the start and once a minute while `onStage()` is held: presenting, rehearsing, the
  speaker window, a live session as host or guest. A crash leaves the last minute, never a lock.

**So a new feature cannot forget:** the things only a stage does (keep the screen awake, open a second window, join a
room) go through wrappers that call `onStage()`. A check in `check-ownership` fails when a file calls the browser for
one of them directly. Other long work (an export, an import, a recording, a chat answer) sets a plain `busy` flag that
only the note and "Update now" read. Forgetting that one costs a badly timed note, which waits for five minutes
without a key or pointer anyway.

**The test at an opening:** 8 hours since `usedAt`, 48 hours since `stagedAt`, and no hold. An urgent release skips
the first. So does a yes.

- **Time zones and summer time** change nothing: these are elapsed times. "Until a date" ends when that day ends where
  the person is.
- **A clock set back** puts a time in the future. Feybon treats it as "just now". A hold more than 30 days ahead
  counts as 30 days.
- **A clock set forward** can make 8 hours pass at once. The cost is one early change, at an opening.
- **Another device** has its own times and its own copy. Presenting on the laptop does not hold the phone.

**The weekly note** (and the daily, weekly or monthly one when automatic is off) shows when the version has been ready
that long, 48 hours have passed since `stagedAt`, there is no hold, and nobody has pressed a key for five minutes.

## 8. A bad release, and an urgent fix

- **A day of waiting.** Except an urgent one, nobody gets a release in its first 24 hours, first visits included. We
  use it ourselves in that day.
- **"Open the previous version".** A small script in the page itself, which needs no other file, offers it when the
  Studio has not started after 15 seconds. "Go back" in Settings does the same, and `skip` keeps that version away
  until a higher one is out. Nothing goes back by itself: a slow phone or a closed tab looks exactly like a failed
  start, and would block a good release.
- **Withdrawing** is one line in `versions.json`, and the server's `/` moves back to the release before. The repair is
  always a new, higher number.
- **`reset`** is the last way out: the worker, not the page, reads `versions.json` in the background at every opening,
  so a broken release cannot stop it. `reset` carries a number, and a device obeys each number once. It clears the
  version fields and keeps the person's choices and times (automatic, pace, hold, `usedAt`, `stagedAt`). The next
  opening then takes what the server gives. It is the one case that ignores a hold and the 48 hours, so it is only for
  a release that cannot be escaped any other way.
- **Urgent** is one word in that file. It skips the 8 hours, the day of waiting and the line ahead. With automatic
  updates off it asks at the first quiet moment, whatever the pace, but not within 48 hours after a talk or during a
  hold.

**The way out is tested at every release**, from the real previous one: update, open a deck, edit, go back, reset. A
release that fails this does not go out.

**The worker always updates itself**, as browsers require, so it is the one part without a way back. It stays small
and its changes get the strictest review. The new store must not be named `feybon-*`: today's worker deletes every
store of that name it does not know, so undoing the change would empty it. feybon.com uses the same worker file and
has no releases; it keeps today's behavior.

## 9. What it costs

Measured between two builds a day apart, for the Studio's own files:

| | On disk | Over the line |
|---|---|---|
| Everything that changed in one day, without the export files | 13.7 MB | 3.9 MB |
| The same, with the export files | 16.3 MB | 4.7 MB |
| Everything the Studio can ask for, without the export files | 61.3 MB | 26.0 MB |
| The same, with the export files | 78.1 MB | 32.6 MB |

An update costs at most the last two rows; the real figure is not measured. Any engine change renames the whole engine
folder, so the engine files in use come again even when only 74 of 1,588 differ. The first two rows are what one day
could cost if unchanged files were not fetched again. Naming those files one by one would do that; it is a later
improvement, not needed for the rule.

On the device: today's 17.6 MiB (small) to 25 MiB (strong), plus one more set while two releases are kept. Not
measured: how fast an opening from the record is. It should beat asking the server first, and §10 tests it.

## 10. The order, and what to prove first

**Before anything else, three trials:**

1. On a real iPhone home-screen app, and in Safari: what other pages does the worker see on a reload, after the system
   ended the app, and beside a frozen tab? If it cannot tell, §6 fails.
2. After a newer release is out, does a saved older page still run in full: a palette never opened before, a diagram,
   an export? And offline, right after a switch? Diagrams run in a closed frame the worker cannot serve, so they
   always need the server or the browser's own cache.
3. Is an opening from the record as fast as today's, on a mid-range phone?

**Then, one PR each:**

1. Studio releases, and a test address for `main`. **Live with this for a month.** It may be most of what people need.
2. An address and kept files for each release, the job that moves `/` after a day, and clean-up by release (closes
   #4672).
3. `work-clock` and its check.
4. The worker serves `current`; recovery changes with it. Nothing switches yet but "Update now".
5. Settings: automatic on or off, the pace, hold, go back; the announced change at an opening. For us first, then for
   everyone.
6. Live sessions: two protocol numbers.
7. The desktop app.

**The desktop app** uses the same settings and the same test. Its updater can download and install in two steps, but
on Windows installing closes the app, so it must install on quitting, never when someone opens it to present. Whether
the download survives until then is not known. It waits for the owner's updater key. Apps installed from a deb or rpm,
or by a company, show the version and a link.

## 11. What the reviewers changed

An attacker, an inverter ("how did this fail?") and a fact-checker read the first draft.

- **Cut:** a store of files by hash with a full copy on each device, an automatic fall-back with a blocklist, and a
  save-and-answer exchange between tabs. Each could cause the harm it was meant to prevent.
- **Found:** we have no Studio releases, so "a new version" had no meaning. That is now step 1.
- **Found:** devices without a full copy had none of the protection. Now the rule holds from the first visit.
- **Found:** a withdrawn version could still open on Monday. The worker now asks before it switches.
- **Changed:** "never around a talk" became an honest promise, with a line one opening ahead.
- **Corrected:** the sizes, the file limit, and what Chrome, VS Code and tldraw do.
