---
---

On an iPhone, the Studio no longer gets stuck looking ready but never responding on your first visit. Opening the site and then the Studio right away could leave the Studio's code waiting behind the site's own offline cache: Safari saves to that cache one item at a time, and each part of the Studio waited for everything saved before it. In the iPhone Simulator the Studio sometimes did not start within two and a half minutes.

While the site is still saving a first visit for offline use, it now loads anything the cache does not hold straight from the network, and reads the cache only for what it already holds. Offline, or when the network no longer has a file the cache still holds, it answers from the cache. Visits where nothing new is being saved load from the cache as before.
