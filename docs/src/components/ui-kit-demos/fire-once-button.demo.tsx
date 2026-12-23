import { useState } from "react"
import { Button } from "@/components/ui/button"
import { FireOnceButton } from "@/components/ui/fire-once-button"

export default function FireOnceButtonDemo() {
  const [sent, setSent] = useState(0)
  const [key, setKey] = useState(0)
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex gap-2">
        <FireOnceButton
          key={key}
          className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-(--ctl-disabled-opacity)"
          onClick={() => setSent((n) => n + 1)}
        >
          Send to the board
        </FireOnceButton>
        <Button variant="outline" onClick={() => setKey((k) => k + 1)}>
          Reset
        </Button>
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Sent {sent} {sent === 1 ? "time" : "times"}. Double-click it: it still sends once.
      </p>
    </div>
  )
}
