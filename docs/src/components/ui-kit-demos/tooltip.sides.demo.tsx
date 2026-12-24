import { Button } from "@/components/ui/button"
import { Tip } from "@/components/ui/tooltip"

const SIDES = ["top", "right", "bottom", "left"] as const

export default function TooltipSidesDemo() {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {SIDES.map((side) => (
        <Tip key={side} side={side} label={`Opens at the ${side}`}>
          <Button variant="outline" size="sm" className="capitalize">
            {side}
          </Button>
        </Tip>
      ))}
    </div>
  )
}
