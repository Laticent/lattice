import { Badge } from "@/components/ui/badge"
import { Stack, type StackAlign, type StackDirection, type StackGap } from "@/components/ui/stack"
import type { PlaySpec } from "./play"

const spec: PlaySpec = {
  zoom: 1.4,
  from: { "@/components/ui/badge": { Badge }, "@/components/ui/stack": { Stack } },
  knobs: [
    { id: "direction", label: "Direction", options: [["column", "Down"], ["row", "Across"]] },
    { id: "gap", label: "Gap", options: [["2", "Small"], ["4", "Medium"], ["8", "Large"]] },
    { id: "align", label: "Line Up", options: [["start", "Start"], ["center", "Center"], ["end", "End"]] },
  ],
  render: ({ direction, gap, align }) => (
    <Stack direction={direction as StackDirection} gap={gap as StackGap} align={align as StackAlign}>
      <Badge variant="outline">Charts</Badge>
      <Badge variant="outline">Tables and lists</Badge>
      <Badge variant="outline">Images</Badge>
    </Stack>
  ),
}
export default spec
