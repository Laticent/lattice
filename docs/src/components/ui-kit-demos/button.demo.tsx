import { PlusIcon, TrashIcon } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function ButtonDemo() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button>Save</Button>
        <Button variant="outline">Cancel</Button>
        <Button variant="secondary">Duplicate</Button>
        <Button variant="ghost">Skip</Button>
        <Button variant="link">Learn more</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm">
          <PlusIcon /> New project
        </Button>
        <Button variant="destructive" size="sm">
          <TrashIcon /> Delete
        </Button>
        <Button variant="outline" size="icon" aria-label="Add">
          <PlusIcon />
        </Button>
        <Button disabled>Disabled</Button>
      </div>
    </div>
  )
}
