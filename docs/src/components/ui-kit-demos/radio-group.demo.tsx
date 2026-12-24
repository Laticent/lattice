import { useState } from "react"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"

export default function RadioGroupDemo() {
  const [mode, setMode] = useState("pdf")
  const [plan, setPlan] = useState("monthly")
  return (
    <div className="flex flex-col gap-6">
      <RadioGroup value={mode} onValueChange={setMode} aria-label="Export as" className="grid gap-3">
        {[
          ["pdf", "PDF"],
          ["docx", "Word"],
          ["png", "Images"],
        ].map(([value, label]) => (
          <div key={value} className="flex items-center gap-2">
            <RadioGroupItem variant="radio" value={value} id={`export-${value}`} />
            <Label htmlFor={`export-${value}`}>{label}</Label>
          </div>
        ))}
      </RadioGroup>
      <RadioGroup value={plan} onValueChange={setPlan} aria-label="Billing" className="flex flex-wrap gap-2">
        <RadioGroupItem variant="chip" value="monthly">
          Monthly
        </RadioGroupItem>
        <RadioGroupItem variant="chip" value="yearly">
          Yearly
        </RadioGroupItem>
        <RadioGroupItem variant="chip" value="once">
          One time
        </RadioGroupItem>
      </RadioGroup>
    </div>
  )
}
