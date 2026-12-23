import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

export default function TextareaDemo() {
  return (
    <div className="grid w-full max-w-sm gap-2">
      <Label htmlFor="note">Speaker note</Label>
      <Textarea id="note" autosize maxRows={8} placeholder="What you say on this slide. It grows as you type." />
    </div>
  )
}
