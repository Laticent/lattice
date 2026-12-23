import { HelpTip } from "@/components/ui/help-tip"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"

export default function HelpTipDemo() {
  return (
    <div className="flex items-center gap-3">
      <Switch id="fit" defaultChecked />
      <Label htmlFor="fit">Fit text to the slide</Label>
      <HelpTip label="About fitting text">
        When a slide's words overflow, Lattice tightens spacing first and never shrinks the type below the deck's
        smallest size.
      </HelpTip>
    </div>
  )
}
