studio: +63
playground: +70
A closing popover gives focus back to its button only if nothing outside it took focus since it opened, so text typed right after a pick is not lost. The rule sits in the shared popover (ui/popover.tsx) and reuses the press rule menus already have; the rest of the change in the bundle is code moving between shared chunks.
