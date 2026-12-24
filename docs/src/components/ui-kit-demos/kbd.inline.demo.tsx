import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"

export default function KbdInlineDemo() {
  return (
    <div className="flex flex-col items-center gap-4">
      <Button variant="outline">
        Search <Kbd>/</Kbd>
      </Button>
      <p className="text-sm">
        Press <Kbd>Shift</Kbd> <Kbd>Enter</Kbd> for a new line.
      </p>
    </div>
  )
}
