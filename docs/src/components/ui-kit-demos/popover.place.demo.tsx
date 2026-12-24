import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

const SIDES = ["top", "right", "bottom", "left"] as const

export default function PopoverPlaceDemo() {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {SIDES.map((side) => (
        <Popover key={side}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="capitalize">
              {side}
            </Button>
          </PopoverTrigger>
          <PopoverContent side={side} aria-label={`Opens at the ${side}`} className="w-44 text-sm">
            Opens at the {side}.
          </PopoverContent>
        </Popover>
      ))}
    </div>
  )
}
