studio: +765
playground: +766
The slide sanitizer, eager in the Studio and the Playground, now asks the one link rule (content-policy.js `linkHrefKind`): it drops an address that is not a slide, https, mailto or tel, and gives an allowed link its real address on hover and a safe new tab (owner decision 2026-12-18, event fc7c8b97). Given back first: the lint rules' shared slide-mapping block became one helper.
