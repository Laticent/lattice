import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/sonner"

export default function SonnerDemo() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => toast("Deck saved")}>
        Save
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast("Slide deleted", {
            action: { label: "Undo", onClick: () => toast("Slide restored") },
          })
        }
      >
        Delete a slide
      </Button>
      <Button variant="outline" onClick={() => toast.error("Export failed: the font is missing")}>
        Fail an export
      </Button>
      <Toaster />
    </div>
  )
}
