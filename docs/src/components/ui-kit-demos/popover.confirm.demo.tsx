import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"

export default function PopoverConfirmDemo() {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline">Clear filters</Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64" aria-label="Clear filters">
        <PopoverHeader>
          <PopoverTitle>Clear 4 filters?</PopoverTitle>
          <PopoverDescription>Your saved views stay.</PopoverDescription>
        </PopoverHeader>
        <div className="flex justify-end gap-2 pt-3">
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
            Keep
          </Button>
          <Button size="sm" onClick={() => setOpen(false)}>
            Clear
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
