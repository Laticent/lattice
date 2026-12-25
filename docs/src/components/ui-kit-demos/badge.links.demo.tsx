import { Badge } from "@/components/ui/badge"

export default function BadgeLinksDemo() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge asChild>
        <a href="#links">Version 2.4</a>
      </Badge>
      <Badge asChild variant="outline">
        <a href="#links">Changelog</a>
      </Badge>
      <Badge asChild variant="link">
        <a href="#links">See All</a>
      </Badge>
    </div>
  )
}
