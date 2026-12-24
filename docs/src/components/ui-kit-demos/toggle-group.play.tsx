import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { PlaySpec } from "./play"

const spec: PlaySpec = {
  zoom: 1.4,
  from: { "@/components/ui/toggle-group": { ToggleGroup, ToggleGroupItem } },
  knobs: [
    { id: "variant", label: "Look", options: [["segment", "Joined"], ["chip", "Chips"]] },
    { id: "type", label: "How many can be on", options: [["single", "One"], ["multiple", "Several"]] },
    { id: "state", label: "State", options: [["ready", "Ready"], ["disabled", "Disabled"]] },
  ],
  render: ({ variant, type, state }) => {
    const look = variant as "segment"
    const items = [
      ["charts", "Charts"],
      ["tables", "Tables"],
      ["images", "Images"],
    ].map(([value, label]) => (
      <ToggleGroupItem key={value} variant={look} value={value}>
        {label}
      </ToggleGroupItem>
    ))
    const disabled = state === "disabled"
    return type === "single" ? (
      <ToggleGroup key="one" type="single" variant={look} defaultValue="charts" disabled={disabled} aria-label="Show">
        {items}
      </ToggleGroup>
    ) : (
      <ToggleGroup key="many" type="multiple" variant={look} defaultValue={["charts", "images"]} disabled={disabled} aria-label="Show">
        {items}
      </ToggleGroup>
    )
  },
}
export default spec
