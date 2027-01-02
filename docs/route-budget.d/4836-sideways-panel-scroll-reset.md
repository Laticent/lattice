studio: +80
playground: +68
home: +68
components: +68
getting-started: +68
On a phone held sideways a whole panel scrolls (#4819), so going to another part of it now resets the panel's own scroll too (`ScrollTopOnMount`, ui/keep-mounted.tsx), and "New slide", a centered box there, follows the keyboard as every dialog does (`usePanelKeyboard`, ui/panel.tsx). The rest is CSS and code that loads on a panel's first open.
Studio measured +72 in CI at 64397e5e5 (+68 before), and the 8 left cover compression that shifts by a few bytes when `main` moves.
