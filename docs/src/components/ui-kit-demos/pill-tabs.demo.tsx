import { useState } from "react"
import { PillTabs } from "@/components/ui/pill-tabs"

const TABS = [
  { value: "all", label: "All" },
  { value: "images", label: "Images" },
  { value: "documents", label: "Documents" },
  { value: "links", label: "Links" },
]

export default function PillTabsDemo() {
  const [tab, setTab] = useState("all")
  return (
    <div className="flex flex-col items-center gap-4">
      <PillTabs tabs={TABS} value={tab} onValueChange={setTab} ariaLabel="Files" />
      <p className="text-sm text-muted-foreground">
        Showing: {TABS.find((t) => t.value === tab)?.label}. The caller renders the view.
      </p>
    </div>
  )
}
