import { PlusIcon } from "lucide-react"
import { Button } from "@/components/ui/button"

/** One button with every part it can have, for the page's "What it is made of". */
export default function ButtonMade() {
  return (
    <div style={{ zoom: innerWidth < 500 ? 1.8 : 2.4 }}>
      <Button>
        <PlusIcon />
        <span data-l="">New Project</span>
      </Button>
    </div>
  )
}
