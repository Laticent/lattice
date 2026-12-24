import { Redo2Icon, Undo2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Toolbar, ToolbarSpacer } from "@/components/ui/toolbar"

const steps = { Undo: Undo2Icon, Redo: Redo2Icon }

/** A shorter bar for the page's picture, so the spacer still has room to show on the narrowest phone. */
export default function ToolbarMade() {
  return (
    <Toolbar className="w-full max-w-lg" aria-label="Editor">
      {Object.entries(steps).map(([name, Icon]) => (
        <Button key={name} variant="ghost" size="icon-sm" aria-label={name}>
          <Icon />
        </Button>
      ))}
      <ToolbarSpacer />
      <Button size="sm">Share</Button>
    </Toolbar>
  )
}
