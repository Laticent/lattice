---
---

A Studio tab that stayed open while lattice.style shipped a new version now switches to the new version by itself when its preview needs a chart kind it had not drawn yet, or the slide engine itself. Before, the preview said "This preview couldn't render — Lattice couldn't load part of the app. Reload to continue." and waited for a reload.

Each deploy replaces the site's files, so a tab opened before a deploy cannot load a chart kernel it has not fetched yet from the old version. The preview now asks the site whether it still serves the files this tab came from. If not, it moves to the current page with the deck and the slide you were on, since the Studio saves both before a page closes. If the site still serves them, the failure was the network's, and the card stays as before. It switches at most once a minute, asks at most once a minute while the tab is current, never follows a Wi-Fi sign-in page, and does not switch during a live session, a lesson, a tour or a practice deck. The card's text also no longer ends in two periods.
