import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"

export default function RadioGroupDisabledDemo() {
  return (
    <div className="flex flex-col gap-5">
      <RadioGroup defaultValue="card" aria-label="Pay By" className="gap-4">
        <div className="flex items-center gap-2">
          <RadioGroupItem variant="radio" value="card" id="pay-card" />
          <Label htmlFor="pay-card">Card</Label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem variant="radio" value="invoice" id="pay-invoice" disabled />
          <Label htmlFor="pay-invoice">Invoice (annual plans)</Label>
        </div>
      </RadioGroup>
      <RadioGroup disabled defaultValue="monthly" aria-label="Billing" className="gap-1.5">
        <RadioGroupItem variant="chip" value="monthly">
          Monthly
        </RadioGroupItem>
        <RadioGroupItem variant="chip" value="yearly">
          Yearly
        </RadioGroupItem>
      </RadioGroup>
    </div>
  )
}
