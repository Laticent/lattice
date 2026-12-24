import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

export default function ToggleGroupDisabledDemo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <ToggleGroup type="single" variant="segment" defaultValue="month" aria-label="Period">
        <ToggleGroupItem variant="segment" value="week">
          Week
        </ToggleGroupItem>
        <ToggleGroupItem variant="segment" value="month">
          Month
        </ToggleGroupItem>
        <ToggleGroupItem variant="segment" value="quarter" disabled>
          Quarter
        </ToggleGroupItem>
      </ToggleGroup>
      <ToggleGroup type="multiple" variant="chip" disabled defaultValue={["mine"]} aria-label="Filter Tasks">
        <ToggleGroupItem variant="chip" value="mine">
          Mine
        </ToggleGroupItem>
        <ToggleGroupItem variant="chip" value="late">
          Late
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  )
}
