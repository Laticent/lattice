import { useState } from "react"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"

export default function SliderDisabledDemo() {
  const [seats, setSeats] = useState(25)
  return (
    <div className="grid w-full max-w-xs gap-6">
      <div className="grid gap-3">
        <div className="flex items-center justify-between">
          <Label htmlFor="slider-seats">Seats, in fives</Label>
          <span className="text-sm text-muted-foreground tabular-nums">{seats}</span>
        </div>
        <Slider id="slider-seats" min={5} max={50} step={5} value={seats} onValueChange={setSeats} />
      </div>
      <div className="grid gap-3">
        <Label htmlFor="slider-off">Storage (set by your plan)</Label>
        <Slider id="slider-off" disabled value={40} onValueChange={() => {}} />
      </div>
    </div>
  )
}
