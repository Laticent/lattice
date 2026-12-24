import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"

export default function DialogStillDemo() {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Jump to a Line</Button>
      </DialogTrigger>
      <DialogContent still>
        <DialogHeader>
          <DialogTitle>Jump to a Line</DialogTitle>
          <DialogDescription>Type a number and press Enter.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setOpen(false)
          }}
        >
          <Input aria-label="Line Number" inputMode="numeric" defaultValue="42" />
        </form>
      </DialogContent>
    </Dialog>
  )
}
