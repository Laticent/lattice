import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area"

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September"]

export default function ScrollAreaSidewaysDemo() {
  return (
    <ScrollArea className="w-full max-w-sm rounded-md border">
      <ul className="flex w-max gap-3 p-4">
        {MONTHS.map((m) => (
          <li key={m}>
            <button
              type="button"
              className="w-28 rounded-md bg-accent-soft px-3 py-6 text-center text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {m}
            </button>
          </li>
        ))}
      </ul>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  )
}
