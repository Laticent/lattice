import { toast } from "sonner"
import { Button } from "@/components/ui/button"

export default function SonnerKindsDemo() {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <Button variant="outline" size="sm" onClick={() => toast.success("Invoice sent")}>
        success
      </Button>
      <Button variant="outline" size="sm" onClick={() => toast.info("A new version is ready")}>
        info
      </Button>
      <Button variant="outline" size="sm" onClick={() => toast.warning("Storage is almost full")}>
        warning
      </Button>
      <Button variant="outline" size="sm" onClick={() => toast.error("The card was declined")}>
        error
      </Button>
    </div>
  )
}
