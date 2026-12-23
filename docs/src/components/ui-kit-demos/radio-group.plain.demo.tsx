import { useState } from "react"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"

const PLANS = [
  { value: "team", name: "Team", price: "$12 a seat" },
  { value: "business", name: "Business", price: "$24 a seat" },
]

export default function RadioGroupPlainDemo() {
  const [plan, setPlan] = useState("team")
  return (
    <RadioGroup value={plan} onValueChange={setPlan} aria-label="Plan" className="flex-wrap gap-3">
      {PLANS.map((p) => (
        <RadioGroupItem
          key={p.value}
          variant="plain"
          value={p.value}
          className="w-40 flex-col items-start gap-1 rounded-lg border p-4 text-left text-sm data-[state=checked]:border-(--accent) data-[state=checked]:bg-accent-soft"
        >
          <span className="text-heading">{p.name}</span>
          <span className="font-normal text-muted-foreground">{p.price}</span>
        </RadioGroupItem>
      ))}
    </RadioGroup>
  )
}
