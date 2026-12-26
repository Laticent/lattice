import { BoldIcon, ItalicIcon, UnderlineIcon } from "lucide-react"
import { useState } from "react"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

const ITEM = "size-9 rounded-md hover:bg-accent data-[state=on]:bg-accent-soft data-[state=on]:text-heading"

export default function ToggleGroupPlainDemo() {
  const [marks, setMarks] = useState<string[]>(["bold"])
  return (
    <ToggleGroup type="multiple" variant="plain" value={marks} onValueChange={setMarks} aria-label="Text Style" className="flex gap-1">
      <ToggleGroupItem variant="plain" value="bold" aria-label="Bold" className={ITEM}>
        <BoldIcon className="size-4" />
      </ToggleGroupItem>
      <ToggleGroupItem variant="plain" value="italic" aria-label="Italic" className={ITEM}>
        <ItalicIcon className="size-4" />
      </ToggleGroupItem>
      <ToggleGroupItem variant="plain" value="underline" aria-label="Underline" className={ITEM}>
        <UnderlineIcon className="size-4" />
      </ToggleGroupItem>
    </ToggleGroup>
  )
}
