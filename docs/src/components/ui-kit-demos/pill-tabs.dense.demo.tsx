import { useState } from "react"
import { PillTabs } from "@/components/ui/pill-tabs"

const RANGES = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
]

export default function PillTabsDenseDemo() {
  const [range, setRange] = useState("week")
  return <PillTabs dense tabs={RANGES} value={range} onValueChange={setRange} ariaLabel="Range" />
}
