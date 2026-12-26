import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

export default function DialogFooterCloseDemo() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">What's New</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>What's New in 2.4</DialogTitle>
          <DialogDescription>Faster search, and reports you can schedule.</DialogDescription>
        </DialogHeader>
        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  )
}
