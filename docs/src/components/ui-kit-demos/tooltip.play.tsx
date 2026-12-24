import { SearchIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tip } from "@/components/ui/tooltip"
import type { PlaySpec } from "./play"

const spec: PlaySpec = {
  zoom: 1.5,
  from: { "lucide-react": { SearchIcon }, "@/components/ui/button": { Button }, "@/components/ui/tooltip": { Tip } },
  knobs: [{ id: "side", label: "Side", options: [["top", "Above"], ["right", "Right"], ["bottom", "Below"], ["left", "Left"]] }],
  render: ({ side }) => (
    <Tip label="Search" side={side as "top"}>
      <Button variant="outline" size="icon" aria-label="Search">
        <SearchIcon />
      </Button>
    </Tip>
  ),
}
export default spec
