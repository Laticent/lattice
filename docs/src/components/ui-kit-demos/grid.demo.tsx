import { useState } from "react"
import { Grid } from "@/components/ui/grid"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"

export default function GridDemo() {
  const [min, setMin] = useState(8)
  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex items-center gap-3">
        <Label htmlFor="grid-min" className="shrink-0">
          Column at Least {min}rem
        </Label>
        <Slider id="grid-min" aria-label="Minimum Column Width" min={5} max={16} step={1} value={min} onValueChange={setMin} />
      </div>
      <Grid min={`${min}rem`} gap="3" as="ul">
        {["Orders", "Customers", "Products", "Invoices", "Reports", "Settings"].map((t) => (
          <li key={t} className="rounded-md border bg-card px-3 py-6 text-center text-sm">
            {t}
          </li>
        ))}
      </Grid>
    </div>
  )
}
