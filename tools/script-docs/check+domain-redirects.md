---
group: Test & verify
---
Domain forward check (`tools/check-domain-redirects.mjs`): reads the site's sitemap (the live one, or a local build's with `--sitemap`), asks each host named by `--from` for every page with redirects not followed, and fails on any page that does not answer 301 with the same path and query on https://feybon.com. feybon.org's home page must go to https://feybon.com/overview/ instead (`ROOT_TARGETS`, the owner's call of 2026-12-26). No `--from` host is built in: the command center names each forwarding domain once its redirect rule is in place (#4223). Live network, on demand; not a CI gate.
