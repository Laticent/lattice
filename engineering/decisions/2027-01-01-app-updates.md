---
status: proposed
summary: One Feybon version for everyone; only a release changes feybon.studio, main goes to a test address, and the app changes version quietly when it is opened after a real rest
---

# App updates: which version runs, and when it changes

**Status:** the test address (§2) is built, on the owner's word (2027-01-02); the rest is proposed, to build after
1.0.0. §1 and §2 are for
the owner; the rest is for whoever builds it. Facts about our code were read on `main` at `40ab1e96e` (2027-01-02).
This replaces the first version of this note (#4917), after the owner's decisions of 2027-01-02.

## 1. For the owner

**The rule.** There is one Feybon for everyone. It changes only when you release. An open Feybon never changes: it
fetches the new version in the background and changes over, without a word, when you open it after 8 hours without
work and 48 hours after presenting, rehearsing or a live session. Two things are allowed to come sooner: an urgent
fix, and a rescue from a release that will not start, which also ignores a hold (§8).

This is the end state. The first step is the test address (§2): from then on the Studio changes only when you release,
but still at the next opening, as today. The quiet moments, Hold and Go back are built after 1.0.0.

| What is happening | What you see |
|---|---|
| A new version has been fetched | Nothing. Settings says "1.0.1 is ready" |
| The next opening, after a night's rest | The new version. Settings has "What's new" and "Go back" |
| You open it again after lunch, or your phone had closed it | The version you had this morning |
| You type, chat, export or read | No change, ever, while Feybon is open |
| You present (on stage or in the speaker window), rehearse, or are in a live session | No change, and none for 48 hours after. An urgent fix waits one hour |
| You want peace for a while | Settings, "Hold updates": a day, a week, or until a date, 30 days at most |
| Two tabs are open | Both stay on one version until all are closed |
| You never close Feybon | After a week, in a quiet moment, one small note: "Feybon 1.0.1 is ready. Update now / Later". "Later" asks again in a week. Without it, this person would never update |
| You turned automatic updates off | That same note, at the pace you chose: daily, weekly or monthly. It never changes without a yes |
| You are offline, the download stopped, or the device is full | The version you have |
| The new version does not start | After 15 seconds, a button: "Open the previous version" |
| We withdraw a bad version | You do not get it. If you already had it, you can go back, and a repaired version follows |
| An urgent fix | It comes at the next opening, without the 8 or the 48 hours, but not in the first hour after a talk or live session, so a crash and a restart in the middle of one change nothing. On a conference day it can arrive between two talks. If you never close Feybon, the small note asks after a day |
| An urgent fix, but you are on hold or automatic is off | It asks once, in a quiet moment: "A security fix is ready. Update now / Later". After "Later" it comes when the hold ends; with automatic off it stays in Settings, and the usual note goes on at your pace |
| A guest joins with a different version | They join (§6) |
| The desktop app | The same settings. No "Go back": you would install the older version by hand |

**What we cannot promise.** No clock can see a talk that is still to come. A person who stops at 10 pm and presents at
9 am has rested for 11 hours, and can meet a new version on stage. Without a line ahead, only "Hold" prevents that,
and only for those who know it is there.

**Not now:**

- **An early group, or a share of people chosen at random,** makes sense when a release reaches so many people that
  one bad day costs more than keeping two versions alive. Until then the test address does that job.
- **A slow version (LTS)** makes sense when a company pays for it. Each one is another build for every urgent fix.

## 2. The test address, and how we release

**Until this landed, every merge that touches the Studio went to feybon.studio:** 12 to 23 times a day over five full
days. Now those merges go to `test.feybon.studio`, and only a release goes to feybon.studio. Release
candidates go to feybon.studio until 1.0.0 is out; after that they stay on test.

You, we and anyone who wants to help can use the test address. It is called "Feybon Test", changes many times a day,
and can break.

**Its decks are its own.** A browser keeps each address apart, so your decks are not there, and what you do there does
not reach feybon.studio. That is also why Google Drive stays off on test: with it, both would write to the same Drive
folder, and a deck deleted on test would be deleted for real.

- **To bring one deck over:** export it as a `.feybon` file and add it in the Library on the other address.
- **To bring everything:** Settings, "Backup & restore", on both. Decks are added and never overwritten, but most of
  your settings are replaced by those in the backup, and the AI key is not in it.
- **From test back to feybon.studio** we promise nothing. Test may already write something the released Feybon does
  not know; a `.feybon` file then refuses to open, and a backup may not warn you.

### Should it exist before 1.0.0? Yes

| | Before 1.0.0 | After |
|---|---|---|
| The first people | Get 1.0.0 | Get 1.0.0, then 12 to 23 changes a day under the same number |
| The release path | Tried once with a release candidate, when a mistake costs nothing | Tried for the first time with real people on it |
| A fix in the first week | Seen on the test address first | Goes straight to everyone |
| Until 1.0.0 is out | feybon.studio stands still at the last candidate | Keeps moving |

If we do not do it first, nothing breaks on release day. We lose what a release is for: "1.0.0" would mean something
else every hour.

**What it takes from you:** a yes to one change in how we publish, and in Cloudflare the address: add
`test.feybon.studio` to the project and [point its DNS record at the
branch](https://developers.cloudflare.com/pages/how-to/custom-branch-aliases/). The record must be proxied by
Cloudflare, or the address shows the real Studio. No new hosting, no new key.

**What it takes from us,** in one or two pull requests:

1. `studio-test-publish.yml` sends a push to `main` to the project's `test` branch, and `studio-publish.yml` publishes
   feybon.studio only from a release's tag.
2. That publish starts when Release (publish) has finished (`workflow_run`). The release pushes its tag with GitHub's own
   token, and [such a push starts no other workflow](https://docs.github.com/en/actions/concepts/security/github_token).
   Starting it from the release itself would need `actions: write` beside the npm token; this way needs nothing new.
   `tools/studio-release.js` then refuses anything older than what feybon.studio serves.
3. `live-check.yml` follows the address that was published, with the tests of that version. `page-count-canary.yml`
   skips test, where we count nothing, and holds feybon.studio to the loader of its own release. Otherwise both would
   raise false alarms.
4. The test build is the release build, marked when it is staged (`stage-studio-origin.mjs --test`): its address in the
   security policy, its own app name, a "Test" label on the logo, and "do not index" kept for search engines. Drive
   stays off because Google does not know the address: nobody adds it to the sign-in client's allowed origins.

**feybon.com** keeps following `main` for now, so its docs can describe a feature some days before feybon.studio has
it. "What's new" comes from the release notes, so that one is always right.

### An urgent fix when `main` holds unfinished work

It is just another release: one version is out, so there is one build to make.

| | Release `main` | The release's tag plus the fix |
|---|---|---|
| What goes out | The fix and everything merged since | Only the fix |
| Work for one maintainer | The normal release, nothing extra | A branch from the tag, the fix copied onto it, its own CI run, a tag, and the version and its notes carried back to `main` |
| Risk | Unreleased work goes out in a hurry | The fix was tested beside newer code, and runs beside older code |
| Works today | Yes | No |

**My pick: the tag plus the fix,** because on a bad day nobody should have to judge a week of other changes. The fix
goes into `main` first, through the test address, then onto the tag. If nothing else was merged since the release, the
two are the same, and we release `main`.

It needs four changes: CI for that branch (today it runs only for pull requests into `main`), the two release
workflows and their tool, the Studio's publish and live check, which refuse a commit that is not on `main`, and the
`automation` environment, which holds the npm token and admits only `main`; that last one is yours. **Until a rehearsal has passed, an urgent fix releases `main`.**

**How someone reports a serious defect:** Send feedback, on either address. The report names the version and build
(#4915). The owner decides what is urgent.

## 3. What is true today

- The service worker (the small program a browser keeps for a site, `docs/public/sw.js`) asks the network for the page
  first, and opens the saved Studio after 5 silent seconds (#4880). So almost every opening is the newest build.
- It takes over at once (`skipWaiting`, `clients.claim`), and two rules delete stored files that the newest build no
  longer uses (`evictLeftovers`, `sweepEntries`).
- A publish removes the files of the one before, so a tab left open can ask for a file that is gone.
  `stale-deploy-recovery.js` then swaps the page for the newest build.
- Files under `/_astro/` and `/playground/v/<hash>/` are named by their content, so two versions can sit side by side.
  A few files the Studio reads keep one name forever: `/studio/component-catalog.json`, `/studio/modifier-vocab.json`,
  the voice lessons.
- The store grows with every update (#4672: 17.6 to 30.5 MiB on a small device). Under pressure a browser clears
  everything for the site at once, decks included.
- #4693 (open): two tabs of today's Studio on one deck lose or double text in 143 of 200 runs. With that fix, a fixed
  tab beside an old one still does in 38 of 200. So tabs must never mix versions, and #4693 must land first.
- A live session needs the same protocol number on both sides (`PROTOCOL_VERSION`, 2), or the guest is stopped.

## 4. What others do, and what each browser can do

Browsers themselves let [a new worker wait until every tab is
closed](https://web.dev/articles/service-worker-lifecycle), because [two versions on one storage is where sites
break](https://jakearchibald.com/2020/multiple-versions-same-time/).
[Chrome](https://support.google.com/chrome/answer/95414) updates on close and reopen, and [reminds
companies](https://support.google.com/chrome/a/answer/7679871) over 7 days by default.
[Android](https://source.android.com/docs/core/ota/ab) returns to the old system when the new one fails to start.

**Nobody we found looks at whether the person is about to present.** That part is ours, and nobody has tried it for
us.

**Browsers,** from documents and not from devices (§9 lists what to prove on them): all can serve a saved version and
replace themselves. None can be counted on to check while closed, so Feybon checks at each opening and every 6 hours
while visible, and a version is ready only if it had arrived before the last close. All clear a site's storage under
pressure, and a Safari tab also after [7 days of Safari use without a
visit](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/). An iPhone home-screen app has [its
own storage](https://webkit.org/blog/14403/updates-to-storage-policy/), apart from Safari's.

**When storage is cleared, the choices go too:** the hold and "automatic off" are lost, and the newest version opens.
So turning on either one calls `askToKeepStorage` (`storage-durability.ts`), and Settings says so if the browser
refuses.

## 5. Where a version lives

**A version is a release's saved page.** The page names its code by content, so the page alone decides which code
runs. We need four things:

1. **On the server, each release has an address of its own,** `/versions/1.0.1/`, with its page and the few files that
   keep one name. Everything a release can ask for stays reachable for 120 days after the next release replaces it.
   Nothing of a release is ever fetched by a plain path, because that path belongs to the newest.
2. **On the device, one small record** in IndexedDB: `{ current, ready, previous, skip, askedFor, automatic, pace,
   holdUntil, usedAt, stagedAt }`. It changes only inside one read-and-write transaction. **The switch is one such
   write**: a crash leaves the old value or the new one.
3. **The worker answers an opening with `current`'s page.** On the first visit there is no worker yet, so the server
   decides: its `/` is the newest release, and `current` takes that page's number. So the rule holds from the first
   visit, on every device, without a full copy.
4. **Clean-up keeps every file of `current`, `ready` and `previous`.** It replaces both of today's rules, and is the
   rule #4672 asks for. A file is deleted only when no kept release names it and every open page has said which
   version it is.

**Ready** means: the new page, its startup files, and the files of the kinds this person used in the last version (the
palette, the fonts, the charts, the export parts) are all stored. That is enough to open and present offline, except a
diagram, which needs the line unless the browser still has its files (§9). The rest comes when needed, as today. The
page downloads while idle, a few files at a time, not on a data saver, and not while presenting or live. The worker
checks that the files are there again at the switch.

**No room:** the partial version is removed, `current` stays, Settings says so. **No record:** the release the
server's `/` gives. **The record cannot be read within a second:** the page of the kept release, never the network's
newest; a copy of the record sits beside the stored pages for this.

**What we do until then (the owner, 2027-01-02).** Each publish keeps the files of earlier versions online for 30 days,
at most 15,000 files in all (`docs/scripts/keep-old-files.mjs`; RELEASE.md, "The Studio"). Measured on two builds of
2027-01-02: one that changes the engine adds 1,795 files and 59 MB, so about six versions fit. That is enough for
releases. On the test address, busy days reach the limit before the 30 days.

**Where old files live.** At one release a week, 120 days is about 17 releases and up to 46,500 files. Cloudflare
Pages allows [100,000 on paid plans and 20,000 on the free
one](https://developers.cloudflare.com/pages/platform/limits/). On a paid plan each publish carries the kept files. On
the free plan they need a storage bucket. Which plan we have must be checked. This replaces the options in
`2026-09-15-playground-asset-retention.md`.

## 6. The opening, the tabs, and stored data

**The worker decides once per opening:**

1. Is any other Studio page open, a reloading one included? Serve `current`.
2. Is `ready` set and not `skip`, and does the test in §7 pass? If not, serve `current`. With `automatic` off,
   `askedFor` must name it too.
3. Ask `versions.json` whether `ready` is still good, for at most one second. No answer, or withdrawn: serve
   `current`.
4. Write the record, and serve the new page.

Only step 3 waits, and only when it is about to switch. Two tabs restored together share one answer.

**"Update now"** works only when this is the only tab, so no tab is ever reloaded under someone's hands. It asks
`versions.json`, checks the files, writes the record, and only then reloads. While an export, an import, a recording
or a chat answer runs, the button waits for it. With others open, the note says "Close your other Feybon tabs. The
update comes when you next open it." The yes is remembered (`askedFor`), and that opening skips the 8 hours, not the
48 and not a hold; a yes to an urgent fix skips the hold too.

**A page brought back from the browser's memory,** or loaded around the worker by a hard reload, compares its own
build tag (#4915) with `current`. If they differ it reloads once, before it touches a deck.

**Recovery must change with this.** `stale-deploy-recovery.js` calls a page stale when the live page differs. Here
that is normal, and the script would pull people onto the newest version in the middle of work. It must compare with
`current`'s own page instead, and never swap by itself once a deck is open.

**Stored data.** **A release never makes stored data unreadable to the release before it.** New fields are fine. A
change of format takes two releases: the first learns to read it, the next one writes it. An IndexedDB number is never
raised on a store that holds someone's work, because the older code could then not open it at all. A person can skip
releases, so each release also names the oldest one that can read its data, and "Go back" shows only when `previous`
is that one or newer. `feybon-doc.js` and Drive sync go on refusing newer documents without changing them; the message
becomes "Update Feybon to open this", with the button. Today Drive says "reload", which would not help.

**Live sessions.** With one version for everyone, people still differ for some days: the 48 hours, a hold, automatic
off. Two ways:

- **A release that changes the protocol speaks two numbers,** the new and the old. It costs keeping old code for 60
  days, in the rare release that needs it.
- **Guests open the host's version for that session.** The saved pages would make it possible, but it puts two
  versions on one store when the guest has another tab open, which is how decks get lost (#4693), and the guest
  downloads a version in the minute before a talk.

**My pick: two numbers.** It is the smaller rule, because most releases never touch it: an older Feybon already
ignores a message it does not know (`decodeControl`, `protocol.ts`). So a new message that nobody has to answer needs
no new number. A change to an old message, a message that needs an answer, or a change to the shared deck does. The
number changes at most once in 60 days, so there are never more than two. A room uses the older number for the 60 days
both are supported, so a guest who comes late on the older release still gets in. "Reload to join" becomes "Update and
join", or "Ask the host to update", for someone older than that. If a session moves to a new host, only someone who
speaks the room's number can take it. **The corrected message should ship early,** because old versions keep their old
words.

**How long is an old version good?** Its files for 120 days after it is replaced. Live sessions for 60. After that
Feybon still opens, edits and exports what it has stored, and says what no longer works and why.

## 7. When someone is working

Because an open Feybon never changes, most work needs no special report. One module, `work-clock`, keeps two times.

- **`usedAt`**: any key, pointer or wheel, and once a minute while a Studio page is visible. So looking counts, and
  typing, chatting or applying a finish count without any feature saying so.
- **`stagedAt`**: written at the start and once a minute while `onStage()` is held: presenting, rehearsing, the
  speaker window, a live session as host or guest. A crash leaves the last minute, never a lock.

**So a new feature cannot forget:** what only a stage does (keep the screen awake, open a second window, join a room)
goes through wrappers that call `onStage()`, and a check in `check-ownership` fails on a direct call. Other long work
(an export, an import, a recording, a chat answer) sets a plain `busy` flag that only the note and "Update now" read.

**The test at an opening:** 8 hours since `usedAt`, 48 hours since `stagedAt`, and no hold. A yes skips the 8 hours,
and a yes to an urgent fix skips the hold. An urgent release needs only one hour since `stagedAt` and no hold; that
hour is there because a browser can crash in the middle of a talk, and the person opens Feybon again at once.

- **Clocks.** These are elapsed times, so time zones change nothing. A time in the future counts as "just now", and a
  hold of more than 30 days as 30. A clock set forward costs one early change, at an opening.
- **Another device** has its own times and its own copy. Presenting on the laptop does not hold the phone.

**The small note** shows when a version has been ready for a week (or for the pace chosen, when automatic is off), 48
hours have passed since `stagedAt`, there is no hold, and nobody has pressed a key for five minutes. An urgent fix
that must ask shows once, five quiet minutes and one hour after `stagedAt` being enough, hold or not, whatever the
pace. It also shows to someone who has kept Feybon open for a day since it was ready.

## 8. A bad release, and an urgent fix

- **"Open the previous version".** A small script in the page itself, which needs no other file, offers it when the
  Studio has not started after 15 seconds. "Go back" in Settings does the same, and `skip` keeps that version away
  until a higher one is out. Nothing goes back by itself: a slow phone or a closed tab looks exactly like a failed
  start, and would block a good release.
- **Withdrawing** is one line in `versions.json`, and feybon.studio is published again from the release before. The
  publish takes that list and the kept files from `main`, never from the old tag, or it would undo the withdrawal. The
  repair is always a new, higher number.
- **`reset`** is the last way out: the worker, not the page, reads `versions.json` in the background at every opening,
  so a broken release cannot stop it. `reset` carries a number, and a device obeys each number once. It clears the
  version fields and keeps the person's choices and times (automatic, pace, hold, `usedAt`, `stagedAt`). The next
  opening then takes what the server gives. It is the one case that ignores a hold and the 48 hours, so it is only for
  a release that cannot be escaped any other way.
- **Urgent** is one word in that file. §7 says what it skips.

**The way out is tested at every release**, from the real previous one: update, open a deck, edit, go back, reset. A
release that fails this does not go out.

**The worker always updates itself**, as browsers require, so it is the one part without a way back. It stays small
and its changes get the strictest review. The new store must not be named `feybon-*`: today's worker deletes every
store of that name it does not know, so undoing the change would empty it. feybon.com uses the same worker file and
has no releases; it keeps today's behavior.

## 9. What it costs, and the order

**An update** costs at most 26.0 MB over the line for a person who has used everything, or 32.6 with the export files.
What really changed in one day was 3.9 and 4.7.

**Before 1.0.0:** the test address (§2). Then live with releases alone for a month. It may be most of what people
need: the Studio would change once a week instead of every hour.

**Before building the rest, three trials:**

1. On a real iPhone home-screen app, and in Safari: what other pages does the worker see on a reload, after the system
   ended the app, and beside a frozen tab? If it cannot tell, §6 fails.
2. After a newer release is out, does a saved older page still run in full: a palette never opened before, a diagram,
   an export? And offline, right after a switch? Diagrams run in a closed frame the worker cannot serve, so they
   always need the server or the browser's own cache.
3. Is an opening from the record as fast as today's, on a mid-range phone?

**Then, one PR each:**

1. The urgent path: CI and the release tool for a fix on a tag, with a rehearsal.
2. An address and kept files for each release, and clean-up by release (closes #4672).
3. `work-clock` and its check.
4. The worker serves `current`; recovery changes with it. Nothing switches yet but "Update now".
5. Settings: automatic on or off, the pace, hold, go back, what's new; the quiet change at an opening. On the test
   address first, then for everyone.
6. Live sessions: two protocol numbers.
7. The desktop app.

**The desktop app** has its own version and copy of the site. It will use the same settings and test. On Windows
installing closes the app, so it must install on quitting, never when someone opens it to present. Whether the
download survives until then is not known. It waits for the owner's updater key. Apps installed from a deb or rpm, or
by a company, show the version and a link.
