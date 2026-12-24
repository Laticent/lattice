import { SearchIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tip } from "@/components/ui/tooltip"

/** The tooltip, held open for the page's picture. */
export default function TooltipMade() {
  return (
    <Tip label="Search" forceOpen side="right" sideOffset={18}>
      <Button variant="outline" size="icon" aria-label="Search">
        <SearchIcon />
      </Button>
    </Tip>
  )
}
