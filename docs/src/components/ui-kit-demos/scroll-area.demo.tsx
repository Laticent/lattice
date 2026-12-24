import { useState } from "react"
import { ScrollArea } from "@/components/ui/scroll-area"

const INVOICES = Array.from({ length: 24 }, (_, i) => `Invoice ${i + 1}`)

export default function ScrollAreaDemo() {
  const [current, setCurrent] = useState(INVOICES[0])
  return (
    <ScrollArea className="h-64 w-56 rounded-md border">
      <div className="p-2">
        <h2 className="px-2 pt-2 pb-3 text-sm font-semibold text-heading">Invoices</h2>
        <ul className="flex flex-col gap-0.5">
          {INVOICES.map((s) => (
            <li key={s}>
              <button
                type="button"
                aria-current={s === current ? "true" : undefined}
                onClick={() => setCurrent(s)}
                className="w-full rounded-sm px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-[current]:bg-accent-soft aria-[current]:font-medium aria-[current]:text-heading"
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </ScrollArea>
  )
}
