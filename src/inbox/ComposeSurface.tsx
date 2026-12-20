import { Send } from "lucide-react"
import { type FormEvent, useEffect, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Stack } from "@/components/ui/stack"
import { Textarea } from "@/components/ui/textarea"

export interface Draft {
  to: string
  subject: string
  body: string
}

function ComposeFields({ draft, setDraft, isPhone }: { draft: Draft; setDraft: (d: Draft) => void; isPhone: boolean }) {
  const id = useId()
  return (
    <Stack gap="4">
      <Stack gap="2">
        <Label htmlFor={`${id}-to`}>To</Label>
        <Input
          id={`${id}-to`}
          type="email"
          required
          autoComplete="email"
          placeholder="name@example.com"
          value={draft.to}
          onChange={(e) => setDraft({ ...draft, to: e.target.value })}
        />
      </Stack>
      <Stack gap="2">
        <Label htmlFor={`${id}-subject`}>Subject</Label>
        <Input id={`${id}-subject`} value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
      </Stack>
      <Stack gap="2">
        <Label htmlFor={`${id}-body`}>Message</Label>
        <Textarea
          id={`${id}-body`}
          rows={isPhone ? 8 : 12}
          className="resize-none"
          value={draft.body}
          onChange={(e) => setDraft({ ...draft, body: e.target.value })}
        />
      </Stack>
    </Stack>
  )
}

export function ComposeSurface({
  open,
  onOpenChange,
  initial,
  isPhone,
  onSend,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: Draft
  isPhone: boolean
  onSend: (d: Draft) => void
}) {
  const [draft, setDraft] = useState<Draft>(initial)
  useEffect(() => {
    if (open) setDraft(initial)
  }, [open, initial])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSend(draft)
  }
  const title = draft.subject.startsWith("Re:") ? "Reply" : draft.subject.startsWith("Fwd:") ? "Forward" : "New message"
  const actions = (
    <>
      <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
        Discard
      </Button>
      <Button type="submit">
        <Send />
        Send
      </Button>
    </>
  )

  if (isPhone) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" className="max-h-[92dvh] rounded-t-xl">
          <form onSubmit={submit} className="flex min-h-0 flex-col">
            <SheetHeader>
              <SheetTitle>{title}</SheetTitle>
            </SheetHeader>
            <div className="min-h-0 overflow-y-auto px-4 pb-2">
              <ComposeFields draft={draft} setDraft={setDraft} isPhone />
            </div>
            <SheetFooter className="flex-row justify-end gap-2">{actions}</SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit}>
          <Stack gap="6">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
            </DialogHeader>
            <ComposeFields draft={draft} setDraft={setDraft} isPhone={false} />
            <DialogFooter>{actions}</DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  )
}
