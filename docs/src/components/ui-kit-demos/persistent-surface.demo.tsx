import { useState } from "react"
import { Button } from "@/components/ui/button"
import { DIALOG_BOX, DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { PersistentSurface } from "@/components/ui/persistent-surface"

export default function PersistentSurfaceDemo() {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col items-center gap-3">
      <Button variant="outline" onClick={() => setOpen(true)}>
        Add a slide
      </Button>
      <p className="max-w-xs text-center text-sm text-muted-foreground">
        Type in the box, close it, open it again: the text is still there, because the surface was never torn down.
      </p>
      <PersistentSurface open={open} onOpenChange={setOpen} className={DIALOG_BOX}>
        <DialogTitle className="text-lg font-semibold text-heading">Add a slide</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Search the layouts by name.</DialogDescription>
        <Input aria-label="Search layouts" placeholder="Try “timeline”" />
        <div className="flex justify-end">
          <DialogClose asChild>
            <Button variant="outline">Close</Button>
          </DialogClose>
        </div>
      </PersistentSurface>
    </div>
  )
}
