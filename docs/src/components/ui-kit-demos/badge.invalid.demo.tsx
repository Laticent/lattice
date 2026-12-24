import { Badge } from "@/components/ui/badge"

export default function BadgeInvalidDemo() {
  return (
    <div className="flex flex-col items-center gap-3">
      <ul className="flex flex-wrap items-center gap-2">
        <li>
          <Badge variant="outline">ana@example.com</Badge>
        </li>
        <li>
          <Badge variant="outline" aria-invalid="true" aria-describedby="badge-invalid-note">
            sam@example
          </Badge>
        </li>
      </ul>
      <p id="badge-invalid-note" className="text-sm text-destructive">
        One address is not complete.
      </p>
    </div>
  )
}
