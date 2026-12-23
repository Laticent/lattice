import { useState } from "react"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"

export default function RadioGroupDemo() {
  const [mode, setMode] = useState("pdf")
  const [venue, setVenue] = useState("room")
  return (
    <div className="flex flex-col gap-6">
      <RadioGroup value={mode} onValueChange={setMode} aria-label="Export as" className="grid gap-3">
        {[
          ["pdf", "PDF"],
          ["pptx", "PowerPoint"],
          ["png", "Images"],
        ].map(([value, label]) => (
          <div key={value} className="flex items-center gap-2">
            <RadioGroupItem variant="radio" value={value} id={`export-${value}`} />
            <Label htmlFor={`export-${value}`}>{label}</Label>
          </div>
        ))}
      </RadioGroup>
      <RadioGroup value={venue} onValueChange={setVenue} aria-label="Venue" className="flex flex-wrap gap-2">
        <RadioGroupItem variant="chip" value="room">
          Boardroom
        </RadioGroupItem>
        <RadioGroupItem variant="chip" value="screen">
          Screen share
        </RadioGroupItem>
        <RadioGroupItem variant="chip" value="print">
          Print
        </RadioGroupItem>
      </RadioGroup>
    </div>
  )
}
