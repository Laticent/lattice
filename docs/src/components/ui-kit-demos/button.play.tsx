import { LoaderCircleIcon, PlusIcon, TrashIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { PlaySpec } from "./play"

type ButtonProps = React.ComponentProps<typeof Button>

const spec: PlaySpec = {
  zoom: 1.8,
  from: { "lucide-react": { LoaderCircleIcon, PlusIcon, TrashIcon }, "@/components/ui/button": { Button } },
  knobs: [
    { id: "variant", label: "Weight", options: [["default", "Primary"], ["outline", "Outline"], ["secondary", "Secondary"], ["ghost", "Ghost"], ["link", "Link"], ["destructive", "Destructive"]] },
    { id: "size", label: "Size", options: [["default", "Default"], ["xs", "Extra small"], ["sm", "Small"], ["lg", "Large"]] },
    { id: "state", label: "State", options: [["ready", "Ready"], ["busy", "Busy"], ["disabled", "Disabled"]] },
    { id: "icon", label: "Icon", options: [["no", "None"], ["yes", "Before the label"]] },
  ],
  render: ({ variant, size, state, icon }) => {
    const deletes = variant === "destructive"
    const busy = state === "busy"
    return (
      <Button
        variant={variant === "default" ? undefined : (variant as ButtonProps["variant"])}
        size={size === "default" ? undefined : (size as ButtonProps["size"])}
        disabled={state === "disabled"}
        aria-busy={busy || undefined}
        aria-disabled={busy || undefined}
      >
        {busy ? <LoaderCircleIcon className="animate-spin" /> : icon === "yes" ? deletes ? <TrashIcon /> : <PlusIcon /> : ""}
        {busy ? (deletes ? "Deleting" : "Saving") : deletes ? "Delete project" : icon === "yes" ? "New project" : "Save report"}
      </Button>
    )
  },
}
export default spec
