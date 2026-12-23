import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"

export default function PopoverDemo() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">Image size</Button>
      </PopoverTrigger>
      <PopoverContent className="w-72" aria-label="Image size">
        <PopoverHeader>
          <PopoverTitle>Image size</PopoverTitle>
          <PopoverDescription>In pixels, at 1x.</PopoverDescription>
        </PopoverHeader>
        <div className="grid grid-cols-2 gap-3 pt-3">
          <div className="grid gap-1.5">
            <Label htmlFor="pop-w">Width</Label>
            <Input id="pop-w" defaultValue="1280" inputMode="numeric" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pop-h">Height</Label>
            <Input id="pop-h" defaultValue="720" inputMode="numeric" />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
