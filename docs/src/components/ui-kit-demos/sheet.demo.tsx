import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

export default function SheetDemo() {
  const [numbers, setNumbers] = useState(true)
  return (
    <div className="flex flex-wrap gap-2">
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="outline">Slide settings</Button>
        </SheetTrigger>
        <SheetContent side="right">
          <SheetHeader>
            <SheetTitle>Slide settings</SheetTitle>
            <SheetDescription>Changes apply to this slide only.</SheetDescription>
          </SheetHeader>
          <div className="grid gap-5 px-4">
            <div className="flex items-center gap-3">
              <Switch id="sheet-numbers" checked={numbers} onCheckedChange={setNumbers} />
              <Label htmlFor="sheet-numbers">Show the slide number</Label>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="sheet-note">Speaker note</Label>
              <Textarea id="sheet-note" autosize placeholder="What you say here" />
            </div>
          </div>
          <SheetFooter>
            <SheetClose asChild>
              <Button>Done</Button>
            </SheetClose>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="outline">From the bottom</Button>
        </SheetTrigger>
        <SheetContent side="bottom">
          <SheetHeader>
            <SheetTitle>Share this deck</SheetTitle>
            <SheetDescription>Anyone with the link can view it.</SheetDescription>
          </SheetHeader>
          <SheetFooter>
            <SheetClose asChild>
              <Button>Copy link</Button>
            </SheetClose>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  )
}
