import { useState } from "react"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"

export default function SliderDemo() {
  const [zoom, setZoom] = useState(100)
  return (
    <div className="grid w-full max-w-xs gap-3">
      <div className="flex items-center justify-between">
        <Label htmlFor="zoom">Zoom</Label>
        <span className="text-sm text-muted-foreground tabular-nums">{zoom}%</span>
      </div>
      <Slider id="zoom" aria-label="Zoom" min={50} max={200} step={10} value={zoom} onValueChange={setZoom} />
    </div>
  )
}
