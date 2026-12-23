import { useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"

export default function CheckboxDemo() {
  const [notes, setNotes] = useState<boolean | "indeterminate">(true)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Checkbox id="notes" checked={notes} onCheckedChange={setNotes} />
        <Label htmlFor="notes">Include comments</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="hidden" />
        <Label htmlFor="hidden">Include hidden rows</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="some" checked="indeterminate" />
        <Label htmlFor="some">Some sections</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="locked" checked disabled />
        <Label htmlFor="locked">Embed fonts (always on)</Label>
      </div>
    </div>
  )
}
