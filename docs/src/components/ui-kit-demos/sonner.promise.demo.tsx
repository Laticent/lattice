import { toast } from "sonner"
import { Button } from "@/components/ui/button"

const upload = () => new Promise<void>((done) => window.setTimeout(done, 1600))

export default function SonnerPromiseDemo() {
  return (
    <Button
      variant="outline"
      onClick={() => toast.promise(upload, { loading: "Uploading 3 files", success: "3 files uploaded", error: "Upload failed" })}
    >
      Upload
    </Button>
  )
}
