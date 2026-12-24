import { Badge } from "@/components/ui/badge"

export default function BadgeDemo() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge>Published</Badge>
      <Badge variant="secondary">Draft</Badge>
      <Badge variant="outline">12 files</Badge>
      <Badge variant="destructive">Overdue</Badge>
      <Badge variant="ghost">Archived</Badge>
    </div>
  )
}
