import { useState } from "react"
import { buttonVariants } from "@/components/ui/button"
import { FireOnceButton } from "@/components/ui/fire-once-button"

export default function FireOnceButtonRearmDemo() {
  const [runs, setRuns] = useState(0)
  const sync = async () => {
    await new Promise((done) => window.setTimeout(done, 1200))
    setRuns((n) => n + 1)
  }
  return (
    <div className="flex flex-col items-center gap-3">
      <FireOnceButton rearm="settled" className={buttonVariants({ variant: "outline" })} onClick={sync}>
        Sync Now
      </FireOnceButton>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Synced {runs} {runs === 1 ? "time" : "times"}. Each run takes a second.
      </p>
    </div>
  )
}
