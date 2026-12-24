import { toast } from "sonner"
import { Button } from "@/components/ui/button"

export default function SonnerKindsDemo() {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <Button variant="outline" size="sm" onClick={() => toast.success("Invoice sent")}>
        Success
      </Button>
      <Button variant="outline" size="sm" onClick={() => toast.info("A new version is ready")}>
        Info
      </Button>
      <Button variant="outline" size="sm" onClick={() => toast.warning("Storage is almost full")}>
        Warning
      </Button>
      <Button variant="outline" size="sm" onClick={() => toast.error("The card was declined")}>
        Error
      </Button>
    </div>
  )
}
