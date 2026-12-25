import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

const TERMS = [
  "You own what you make. We store it so you can open it from any device.",
  "You can export everything at any time, in formats other tools can read.",
  "Invoices go out on the first of the month and are due in 30 days.",
  "Either side can end the agreement with 30 days' notice.",
  "When an account closes, its data is deleted within 60 days.",
  "We tell you by email before these terms change.",
]

export default function DialogScrollDemo() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">Read the Terms</Button>
      </DialogTrigger>
      <DialogContent className="max-h-80">
        <DialogHeader>
          <DialogTitle>Terms of Service</DialogTitle>
          <DialogDescription>Last changed 1 March 2027.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 text-sm">
          {TERMS.map((t) => (
            <p key={t}>{t}</p>
          ))}
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Accept</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
