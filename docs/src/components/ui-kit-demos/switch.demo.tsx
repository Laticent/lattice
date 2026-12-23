import { useState } from "react"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"

export default function SwitchDemo() {
  const [numbers, setNumbers] = useState(true)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Switch id="numbers" checked={numbers} onCheckedChange={setNumbers} />
        <Label htmlFor="numbers">Page numbers</Label>
      </div>
      <div className="flex items-center gap-3">
        <Switch id="autosave" defaultChecked={false} />
        <Label htmlFor="autosave">Save as you type</Label>
      </div>
      <div className="flex items-center gap-3">
        <Switch id="sync" disabled />
        <Label htmlFor="sync">Cloud sync (off in this workspace)</Label>
      </div>
    </div>
  )
}
