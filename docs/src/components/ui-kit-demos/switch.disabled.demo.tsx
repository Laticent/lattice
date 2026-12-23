import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"

export default function SwitchDisabledDemo() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Switch id="switch-on" checked disabled />
        <Label htmlFor="switch-on">Security alerts (always on)</Label>
      </div>
      <div className="flex items-center gap-3">
        <Switch id="switch-off" checked={false} disabled />
        <Label htmlFor="switch-off">Beta features (ask an owner)</Label>
      </div>
    </div>
  )
}
