---
---

Live works again on lattice.style. Since 2026-12-12 a guest who opened a Live link waited in the lobby and never joined, because the Studio's new security policy blocked the public relays Live uses to connect two browsers. The Studio now uses five relays we picked by measuring them, and the policy allows exactly those five.

`trysteroTransport`'s `relayUrls` option now takes effect: Trystero 0.26 reads the list as `relayConfig.urls`, so before this fix any list you passed was ignored and Trystero chose its own relays.
