import { Input } from "@/components/ui/input"
import type { PlaySpec } from "./play"

const spec: PlaySpec = {
  zoom: 1.4,
  from: { "@/components/ui/input": { Input } },
  knobs: [
    { id: "text", label: "Text", options: [["full", "Filled In"], ["empty", "Empty"]] },
    { id: "state", label: "State", options: [["ready", "Ready"], ["wrong", "Wrong"], ["disabled", "Disabled"]] },
  ],
  render: ({ text, state }) => (
    <Input
      // A new key per choice: the field owns its text once it is on the page.
      key={text}
      aria-label="Project Name"
      defaultValue={text === "full" ? "Q3 report" : undefined}
      placeholder={text === "empty" ? "Q3 report" : undefined}
      aria-invalid={state === "wrong" ? "true" : undefined}
      disabled={state === "disabled"}
    />
  ),
}
export default spec
