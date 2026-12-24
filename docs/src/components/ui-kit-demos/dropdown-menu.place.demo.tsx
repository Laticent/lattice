import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

const PLACES = [
  { side: "bottom", align: "start" },
  { side: "bottom", align: "end" },
  { side: "right", align: "start" },
  { side: "top", align: "center" },
] as const

export default function DropdownMenuPlaceDemo() {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {PLACES.map((p) => (
        <DropdownMenu key={`${p.side}-${p.align}`}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="capitalize">
              {p.side}, {p.align}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side={p.side} align={p.align}>
            <DropdownMenuItem>Edit</DropdownMenuItem>
            <DropdownMenuItem>Duplicate</DropdownMenuItem>
            <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ))}
    </div>
  )
}
