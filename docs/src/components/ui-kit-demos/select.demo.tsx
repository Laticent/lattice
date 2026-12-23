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
  const [palette, setPalette] = useState("cuoio")
  return (
    <div className="grid w-full max-w-xs gap-2">
      <Label htmlFor="palette">Palette</Label>
      <Select value={palette} onValueChange={setPalette}>
        <SelectTrigger id="palette" className="w-full">
          <SelectValue placeholder="Pick a palette" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Warm</SelectLabel>
            <SelectItem value="cuoio">Cuoio</SelectItem>
            <SelectItem value="terracotta">Terracotta</SelectItem>
          </SelectGroup>
          <SelectSeparator />
          <SelectGroup>
            <SelectLabel>Cool</SelectLabel>
            <SelectItem value="laguna">Laguna</SelectItem>
            <SelectItem value="onyx">Onyx</SelectItem>
            <SelectItem value="ardesia" disabled>
              Ardesia (coming soon)
            </SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  )
}
