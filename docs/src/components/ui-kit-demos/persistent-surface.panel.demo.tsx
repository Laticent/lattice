import { useState } from "react"
import { Button } from "@/components/ui/button"
import { DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { PersistentSurface } from "@/components/ui/persistent-surface"
import { Textarea } from "@/components/ui/textarea"

const PANEL =
  "fixed inset-y-0 right-0 z-(--z-modal) flex w-80 max-w-[calc(100%-3rem)] flex-col gap-4 border-l bg-background p-6 shadow-lg outline-none lx-dialog-motion data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-right data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-right"

export default function PersistentSurfacePanelDemo() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Open the Scratchpad
      </Button>
      <PersistentSurface open={open} onOpenChange={setOpen} className={PANEL}>
        <DialogTitle className="text-lg font-semibold text-heading">Scratchpad</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">What you type stays until you reload.</DialogDescription>
        <Textarea aria-label="Scratchpad" className="min-h-0 flex-1 resize-none" />
        <DialogClose asChild>
          <Button variant="outline">Close</Button>
        </DialogClose>
      </PersistentSurface>
    </>
  )
}
