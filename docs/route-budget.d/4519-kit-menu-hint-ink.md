studio: +760
playground: +740
home: +710
components: +680
getting-started: +690
A popover opens on a phone without raising the keyboard over itself, and a dialog shown inside a frame moves clear of the
keyboard, which Safari does not report there. Both live in the kit's shared popover and keyboard code (popover.tsx,
keyboard-inset.ts), which every route's panels load at startup: 610 to 700 bytes gzipped, measured. Moving the two shared
checks out of focus-return.ts was tried and gave nothing back, since the panels load that file anyway. The Studio's figure
also holds a menu row's shortcut ink (dropdown-menu.tsx, 7 bytes), and each has about 60 bytes for how gzip drifts as main
moves.
