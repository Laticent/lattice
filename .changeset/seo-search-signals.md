---
---

lattice.style now gives search engines cleaner signals. Each plugin's Learn page has its own meta description instead of repeating the plugin page's, the homepage carries a schema.org `WebSite` record so Google can show "Lattice" as the site name, and the README and every published package's `homepage` link to lattice.style (each library to its `/libraries/<name>/` page) instead of GitHub or the retired `laticent.github.io/lattice/` address. The docs build now fails when an indexable page's canonical names another URL, when two pages share a title or description, when the homepage loses its `WebSite` record, or when `/components/` stops linking a component page with a plain `<a href>`.
