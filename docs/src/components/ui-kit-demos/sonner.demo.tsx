import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/sonner"

export default function SonnerDemo() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => toast("Project saved")}>
        Save
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast("File deleted", {
            action: { label: "Undo", onClick: () => toast("File restored") },
          })
        }
      >
        Delete a File
      </Button>
      <Button variant="outline" onClick={() => toast.error("Export failed: the disk is full")}>
        Fail an Export
      </Button>
      <Toaster />
    </div>
  )
}
