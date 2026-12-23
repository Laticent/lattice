import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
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

const EVENTS = Array.from({ length: 30 }, (_, i) => `Order ${1030 - i}`)

export default function SheetScrollDemo() {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline">Activity</Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Activity</SheetTitle>
          <SheetDescription>The last 30 orders.</SheetDescription>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1">
          <ul className="flex flex-col divide-y px-4 text-sm">
            {EVENTS.map((e) => (
              <li key={e} className="flex justify-between py-2">
                <a href="#scroll" className="font-medium text-heading">
                  {e}
                </a>
                <span className="text-muted-foreground">Shipped</span>
              </li>
            ))}
          </ul>
        </ScrollArea>
        <SheetFooter>
          <SheetClose asChild>
            <Button variant="outline">Done</Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
