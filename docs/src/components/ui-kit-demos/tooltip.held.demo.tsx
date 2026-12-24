import { TrashIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Tip } from "@/components/ui/tooltip"

export default function TooltipHeldDemo() {
  const [armed, setArmed] = useState(false)
  return (
    <Tip label={armed ? "Press again to delete" : "Delete"} forceOpen={armed} side="right">
      <Button variant={armed ? "destructive" : "outline"} size="icon" aria-label="Delete" onClick={() => setArmed((a) => !a)}>
        <TrashIcon />
      </Button>
    </Tip>
  )
}
