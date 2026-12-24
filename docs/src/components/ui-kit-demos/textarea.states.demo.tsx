import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

export default function TextareaStatesDemo() {
  return (
    <div className="grid w-full max-w-sm gap-5">
      <div className="grid gap-2">
        <Label htmlFor="text-rows">Address</Label>
        <Textarea id="text-rows" rows={3} placeholder="Street, city, postal code" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="text-bad">Reason</Label>
        <Textarea id="text-bad" aria-invalid="true" aria-describedby="text-bad-error" defaultValue="Late" />
        <p id="text-bad-error" className="text-sm text-destructive">
          Write at least one full sentence.
        </p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="text-off">Internal notes</Label>
        <Textarea id="text-off" disabled value="Only admins can edit this." readOnly />
      </div>
    </div>
  )
}
