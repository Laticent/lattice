import { Badge } from "@/components/ui/badge"
import { Which } from "./which"

export default function BadgeWhich() {
  return (
    <Which
      rows={[
        [<Badge key="1">Published</Badge>, "Primary", "The one status to notice first."],
        [<Badge key="2" variant="secondary">Draft</Badge>, "Secondary", "The usual status, on most rows of a list."],
        [<Badge key="3" variant="outline">12 files</Badge>, "Outline", "A count or a fact, not a status."],
        [<Badge key="4" variant="destructive">Overdue</Badge>, "Destructive", "Something is wrong and needs a person."],
        [<Badge key="5" variant="ghost">Archived</Badge>, "Ghost", "Over and done. It should not draw the eye."],
      ]}
    />
  )
}
