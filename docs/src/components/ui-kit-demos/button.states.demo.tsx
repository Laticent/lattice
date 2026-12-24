import { LoaderCircleIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"

export default function ButtonStatesDemo() {
  const [busy, setBusy] = useState(false)
  const save = () => {
    setBusy(true)
    window.setTimeout(() => setBusy(false), 1600)
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button aria-disabled={busy} aria-busy={busy} onClick={busy ? undefined : save}>
        {busy ? <LoaderCircleIcon className="animate-spin" /> : null}
        {busy ? "Saving" : "Save"}
      </Button>
      <Button disabled>Disabled</Button>
      <Button variant="outline" disabled>
        Disabled
      </Button>
      <Button variant="outline" aria-invalid="true">
        Choose a File
      </Button>
    </div>
  )
}
