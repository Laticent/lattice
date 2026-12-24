import { CheckIcon, ClockIcon, TriangleAlertIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"

export default function BadgeIconsDemo() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge>
        <CheckIcon /> Paid
      </Badge>
      <Badge variant="secondary">
        <ClockIcon /> Pending
      </Badge>
      <Badge variant="destructive">
        <TriangleAlertIcon /> Overdue
      </Badge>
    </div>
  )
}
