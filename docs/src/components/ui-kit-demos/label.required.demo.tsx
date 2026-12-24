import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export default function LabelRequiredDemo() {
  return (
    <div className="grid w-full max-w-xs gap-2">
      <Label htmlFor="label-company">
        Company <span className="font-normal text-muted-foreground">(required)</span>
      </Label>
      <Input id="label-company" required autoComplete="off" />
    </div>
  )
}
