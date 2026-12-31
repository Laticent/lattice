studio: +33
playground: +33
home: +33
components: +33
getting-started: +33
On a phone held sideways a whole panel scrolls (#4819), so going to another part of it now resets the panel's own scroll too (`ScrollTopOnMount`, ui/keep-mounted.tsx). The rest of the fix is CSS, and the swipe's part loads on a panel's first open.
