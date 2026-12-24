import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"

export default function LabelDisabledDemo() {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Checkbox id="label-on" defaultChecked />
        <Label htmlFor="label-on">Weekly summary</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="label-off" className="peer" disabled />
        <Label htmlFor="label-off">Daily summary (paid plans)</Label>
      </div>
    </div>
  )
}
