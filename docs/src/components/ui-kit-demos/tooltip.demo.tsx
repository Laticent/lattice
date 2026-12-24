import { BoldIcon, ItalicIcon, UnderlineIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tip } from "@/components/ui/tooltip"

export default function TooltipDemo() {
  return (
    <div className="flex gap-1">
      <Tip label="Bold">
        <Button variant="ghost" size="icon" aria-label="Bold">
          <BoldIcon />
        </Button>
      </Tip>
      <Tip label="Italic">
        <Button variant="ghost" size="icon" aria-label="Italic">
          <ItalicIcon />
        </Button>
      </Tip>
      <Tip label="Underline">
        <Button variant="ghost" size="icon" aria-label="Underline">
          <UnderlineIcon />
        </Button>
      </Tip>
    </div>
  )
}
