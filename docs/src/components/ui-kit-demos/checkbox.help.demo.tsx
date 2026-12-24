import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"

export default function CheckboxHelpDemo() {
  return (
    <div className="flex max-w-sm items-start gap-2">
      <Checkbox id="check-usage" aria-describedby="check-usage-help" />
      <div className="grid gap-1.5">
        <Label htmlFor="check-usage">Share usage data</Label>
        <p id="check-usage-help" className="text-sm text-muted-foreground">
          Counts of the features you use. Never what you write.
        </p>
      </div>
    </div>
  )
}
