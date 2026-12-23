import { ChevronDownIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"

export default function CollapsibleDemo() {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex w-72 flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <span className="text-sm font-semibold text-heading">3 slides overflow</span>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm">
            {open ? "Hide" : "Show"}
            <ChevronDownIcon className={open ? "rotate-180" : ""} />
          </Button>
        </CollapsibleTrigger>
      </div>
      <div className="rounded-md border px-4 py-2 text-sm">Slide 4: Market size</div>
      <CollapsibleContent className="flex flex-col gap-2">
        <div className="rounded-md border px-4 py-2 text-sm">Slide 9: Unit economics</div>
        <div className="rounded-md border px-4 py-2 text-sm">Slide 14: Hiring plan</div>
      </CollapsibleContent>
    </Collapsible>
  )
}
