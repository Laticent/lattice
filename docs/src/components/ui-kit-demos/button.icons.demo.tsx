import { SearchIcon } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function ButtonIconsDemo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" size="icon-xs" aria-label="Search, Extra Small">
        <SearchIcon />
      </Button>
      <Button variant="outline" size="icon-sm" aria-label="Search, Small">
        <SearchIcon />
      </Button>
      <Button variant="outline" size="icon" aria-label="Search">
        <SearchIcon />
      </Button>
      <Button variant="outline" size="icon-lg" aria-label="Search, Large">
        <SearchIcon />
      </Button>
    </div>
  )
}
