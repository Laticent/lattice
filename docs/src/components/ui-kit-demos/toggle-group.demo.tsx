import { AlignCenterIcon, AlignLeftIcon, AlignRightIcon } from "lucide-react"
import { useState } from "react"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

export default function ToggleGroupDemo() {
  const [view, setView] = useState("grid")
  const [align, setAlign] = useState("left")
  const [filters, setFilters] = useState<string[]>(["charts"])
  return (
    <div className="flex flex-col items-start gap-5">
      <ToggleGroup type="single" variant="segment" value={view} onValueChange={(v) => v && setView(v)} aria-label="View">
        <ToggleGroupItem variant="segment" value="grid">Grid</ToggleGroupItem>
        <ToggleGroupItem variant="segment" value="list">List</ToggleGroupItem>
        <ToggleGroupItem variant="segment" value="outline">Outline</ToggleGroupItem>
      </ToggleGroup>
      <ToggleGroup type="single" variant="segment" value={align} onValueChange={(v) => v && setAlign(v)} aria-label="Align">
        <ToggleGroupItem variant="segment" value="left" aria-label="Align Left">
          <AlignLeftIcon />
        </ToggleGroupItem>
        <ToggleGroupItem variant="segment" value="center" aria-label="Align Center">
          <AlignCenterIcon />
        </ToggleGroupItem>
        <ToggleGroupItem variant="segment" value="right" aria-label="Align Right">
          <AlignRightIcon />
        </ToggleGroupItem>
      </ToggleGroup>
      <ToggleGroup type="multiple" variant="chip" value={filters} onValueChange={setFilters} aria-label="Show">
        <ToggleGroupItem variant="chip" value="charts">Charts</ToggleGroupItem>
        <ToggleGroupItem variant="chip" value="tables">Tables</ToggleGroupItem>
        <ToggleGroupItem variant="chip" value="images">Images</ToggleGroupItem>
      </ToggleGroup>
    </div>
  )
}
