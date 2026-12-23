import { CalendarIcon, ColumnsIcon, ListIcon } from "lucide-react"
import { useState } from "react"
import { PillTabs } from "@/components/ui/pill-tabs"
import { Tip } from "@/components/ui/tooltip"

const VIEWS = [
  { value: "list", label: "List", icon: <ListIcon className="size-4" /> },
  { value: "board", label: "Board", icon: <ColumnsIcon className="size-4" /> },
  { value: "calendar", label: "Calendar", icon: <CalendarIcon className="size-4" /> },
]

export default function PillTabsIconsDemo() {
  const [view, setView] = useState("list")
  return (
    <PillTabs
      iconOnly
      tabs={VIEWS}
      value={view}
      onValueChange={setView}
      ariaLabel="Task view"
      renderHint={(label, tab) => <Tip label={label}>{tab}</Tip>}
    />
  )
}
