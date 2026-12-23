import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Stack, type StackDirection } from "@/components/ui/stack"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

export default function StackDemo() {
  const [direction, setDirection] = useState<StackDirection>("row")
  return (
    <Stack gap="4" align="center">
      <ToggleGroup
        type="single"
        variant="segment"
        value={direction}
        onValueChange={(v) => v && setDirection(v as StackDirection)}
        aria-label="Direction"
      >
        <ToggleGroupItem variant="segment" value="row">row</ToggleGroupItem>
        <ToggleGroupItem variant="segment" value="column">column</ToggleGroupItem>
      </ToggleGroup>
      <Stack direction={direction} gap="2" wrap>
        <Badge variant="outline">Charts</Badge>
        <Badge variant="outline">Tables</Badge>
        <Badge variant="outline">Diagrams</Badge>
        <Badge variant="outline">Imagery</Badge>
      </Stack>
    </Stack>
  )
}
