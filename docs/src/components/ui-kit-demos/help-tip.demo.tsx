import { HelpTip } from "@/components/ui/help-tip"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"

export default function HelpTipDemo() {
  return (
    <div className="flex items-center gap-3">
      <Switch id="stay" defaultChecked />
      <Label htmlFor="stay">Keep me signed in</Label>
      <HelpTip label="About Staying Signed In">
        You stay signed in on this device for 30 days. Turn it off on a computer you share.
      </HelpTip>
    </div>
  )
}
