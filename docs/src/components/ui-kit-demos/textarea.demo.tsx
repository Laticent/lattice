import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

export default function TextareaDemo() {
  return (
    <div className="grid w-full max-w-sm gap-2">
      <Label htmlFor="note">Comment</Label>
      <Textarea id="note" autosize maxRows={8} placeholder="Leave a comment. The box grows as you type." />
    </div>
  )
}
