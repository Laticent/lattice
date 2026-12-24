import { useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"

const ITEMS = ["Email", "SMS", "Push"]

export default function CheckboxAllDemo() {
  const [on, setOn] = useState<string[]>(["Email"])
  const all = on.length === ITEMS.length ? true : on.length ? "indeterminate" : false
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Checkbox id="check-all" checked={all} onCheckedChange={(v) => setOn(v === true ? ITEMS : [])} />
        <Label htmlFor="check-all">All notifications</Label>
      </div>
      {ITEMS.map((item) => (
        <div key={item} className="flex items-center gap-2 pl-6">
          <Checkbox
            id={`check-${item}`}
            checked={on.includes(item)}
            onCheckedChange={(v) => setOn((s) => (v === true ? [...s, item] : s.filter((x) => x !== item)))}
          />
          <Label htmlFor={`check-${item}`}>{item}</Label>
        </div>
      ))}
    </div>
  )
}
