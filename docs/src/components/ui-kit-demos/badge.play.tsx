import { CheckIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { PlaySpec } from "./play"

const WORDS: Record<string, string> = { default: "Published", secondary: "Draft", outline: "12 files", destructive: "Overdue", ghost: "Archived" }

const spec: PlaySpec = {
  zoom: 2.4,
  from: { "lucide-react": { CheckIcon }, "@/components/ui/badge": { Badge } },
  knobs: [
    { id: "variant", label: "Weight", options: [["default", "Primary"], ["secondary", "Secondary"], ["outline", "Outline"], ["destructive", "Destructive"], ["ghost", "Ghost"]] },
    { id: "icon", label: "Icon", options: [["no", "None"], ["yes", "Before the word"]] },
  ],
  render: ({ variant, icon }) => (
    <Badge variant={variant === "default" ? undefined : (variant as React.ComponentProps<typeof Badge>["variant"])}>
      {icon === "yes" ? <CheckIcon /> : ""}
      {WORDS[variant]}
    </Badge>
  ),
}
export default spec
