import { SaveIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Tip } from "@/components/ui/tooltip"

export default function TooltipShortcutDemo() {
  return (
    <Tip
      delayDuration={0}
      label={
        <span className="flex items-center gap-2">
          Save <Kbd>Ctrl S</Kbd>
        </span>
      }
    >
      <Button variant="outline" size="icon" aria-label="Save">
        <SaveIcon />
      </Button>
    </Tip>
  )
}
