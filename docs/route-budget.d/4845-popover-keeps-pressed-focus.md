studio: +120
playground: +127
A closing popover gives focus back to its button only if nothing outside it took focus since it opened, so text typed right after a pick is not lost. A press on the popover's own button never counts as that. The rule sits in the shared popover (ui/popover.tsx) and reuses the press rule menus already have; the rest of the change in the bundle is code moving between shared chunks.
