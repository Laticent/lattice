import type * as React from "react"

import { cn } from "@/lib/utils"

// A row of controls with a rule under it: the Studio's toolbar look, from the shared control layer
// (lib/ui/controls.tokens.css). The exported player's bar wears the same look as `.lx-ctl-bar`
// (lib/ui/controls.css), and docs/e2e/control-parity.spec.ts pixel-compares the two.
//
// It names no role. `role="toolbar"` promises arrow-key roving focus (StudioShell's deck-action bar
// explains why it is a `group`), so a caller that implements that pattern passes the role itself.
const toolbarClass =
  "flex items-center gap-(--ctl-bar-gap) border-b border-border px-(--ctl-bar-pad-x) py-(--ctl-bar-pad-y) font-sans text-foreground"

function Toolbar({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="toolbar" className={cn(toolbarClass, className)} {...props} />
}

/** Pushes the groups after it to the bar's far end: put it between the groups that should sit apart. It takes the
 *  space left over, so the bar needs no margin and no hand-made `flex-1` div (ui-kit inbox round 1 wrote one). */
function ToolbarSpacer({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="toolbar-spacer" aria-hidden="true" className={cn("flex-1", className)} {...props} />
}

export { Toolbar, ToolbarSpacer, toolbarClass }
