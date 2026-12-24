import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export default function DropdownMenuStatesDemo() {
  const [done, setDone] = useState(false)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">View</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-52">
        <DropdownMenuLabel inset>Tasks</DropdownMenuLabel>
        <DropdownMenuCheckboxItem checked={done} onCheckedChange={setDone}>
          Show finished
        </DropdownMenuCheckboxItem>
        <DropdownMenuItem inset>Collapse all</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem inset disabled>
          Restore (nothing deleted)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
