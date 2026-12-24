import { ArrowUpRightIcon } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function ButtonLinkDemo() {
  return (
    <Button asChild variant="outline">
      <a href="https://laticent.github.io/kits/">
        Open the Site <ArrowUpRightIcon />
      </a>
    </Button>
  )
}
