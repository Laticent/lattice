import { BoldIcon, ItalicIcon, LinkIcon, ListIcon, ListOrderedIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { Toolbar } from "@/components/ui/toolbar"

export default function ToolbarGroupsDemo() {
  return (
    <Toolbar className="w-full max-w-sm" aria-label="Formatting">
      <Button variant="ghost" size="icon-sm" aria-label="Bold">
        <BoldIcon />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Italic">
        <ItalicIcon />
      </Button>
      <Separator orientation="vertical" className="h-5" />
      <Button variant="ghost" size="icon-sm" aria-label="Bulleted List">
        <ListIcon />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Numbered List">
        <ListOrderedIcon />
      </Button>
      <Separator orientation="vertical" className="h-5" />
      <Button variant="ghost" size="icon-sm" aria-label="Add a Link">
        <LinkIcon />
      </Button>
    </Toolbar>
  )
}
