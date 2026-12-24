import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export default function LabelDemo() {
  return (
    <div className="grid w-full max-w-xs gap-4">
      <div className="grid gap-2">
        <Label htmlFor="author">Author</Label>
        <Input id="author" placeholder="Your name" />
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="show-author" />
        <Label htmlFor="show-author">Show the author on the page</Label>
      </div>
    </div>
  )
}
