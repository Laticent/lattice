import { PlusIcon, Redo2Icon, Share2Icon, Undo2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Toolbar, ToolbarSpacer } from "@/components/ui/toolbar"
import { Tip } from "@/components/ui/tooltip"

export default function ToolbarDemo() {
  return (
    <Toolbar className="w-full max-w-lg" aria-label="Editor">
      <Tip label="Undo">
        <Button variant="ghost" size="icon-sm" aria-label="Undo">
          <Undo2Icon />
        </Button>
      </Tip>
      <Tip label="Redo">
        <Button variant="ghost" size="icon-sm" aria-label="Redo">
          <Redo2Icon />
        </Button>
      </Tip>
      <Button variant="ghost" size="sm">
        <PlusIcon /> File
      </Button>
      <ToolbarSpacer />
      <Button size="sm">
        <Share2Icon /> Share
      </Button>
    </Toolbar>
  )
}
