import { Redo2Icon, Share2Icon, Undo2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Toolbar, ToolbarSpacer } from "@/components/ui/toolbar"

/** A shorter bar for the page's picture, so the spacer still has room to show on the narrowest phone. */
export default function ToolbarMade() {
  return (
    <Toolbar className="w-full max-w-lg" aria-label="Editor">
      <Button variant="ghost" size="icon-sm" aria-label="Undo">
        <Undo2Icon />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Redo">
        <Redo2Icon />
      </Button>
      <ToolbarSpacer />
      <Button size="sm">
        <Share2Icon /> Share
      </Button>
    </Toolbar>
  )
}
