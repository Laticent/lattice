import { useState } from "react"
import { PillTabs } from "@/components/ui/pill-tabs"
import { Slider } from "@/components/ui/slider"

const TABS = ["All", "Open", "Waiting", "Closed", "Archived"].map((label) => ({ value: label.toLowerCase(), label }))

export default function PillTabsOverflowDemo() {
  const [tab, setTab] = useState("all")
  const [width, setWidth] = useState(60)
  return (
    <div className="flex w-full max-w-lg flex-col gap-5">
      <Slider aria-label="Row width" min={45} max={100} value={width} onValueChange={setWidth} />
      <div className="rounded-lg border border-dashed p-2" style={{ width: `${width}%` }}>
        <PillTabs
          tabs={TABS}
          value={tab}
          onValueChange={setTab}
          ariaLabel="Ticket status"
          overflow={{ hideFirst: ["archived", "closed"] }}
        />
      </div>
    </div>
  )
}
