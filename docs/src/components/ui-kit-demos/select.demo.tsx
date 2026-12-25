import { useState } from "react"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export default function SelectDemo() {
  const [zone, setZone] = useState("rome")
  return (
    <div className="grid w-full max-w-xs gap-2">
      <Label htmlFor="zone">Time Zone</Label>
      <Select value={zone} onValueChange={setZone}>
        <SelectTrigger id="zone" className="w-full">
          <SelectValue placeholder="Pick a time zone" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Europe</SelectLabel>
            <SelectItem value="rome">Rome</SelectItem>
            <SelectItem value="berlin">Berlin</SelectItem>
          </SelectGroup>
          <SelectSeparator />
          <SelectGroup>
            <SelectLabel>Asia</SelectLabel>
            <SelectItem value="tokyo">Tokyo</SelectItem>
            <SelectItem value="seoul">Seoul</SelectItem>
            <SelectItem value="mumbai" disabled>
              Mumbai (not available)
            </SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  )
}
