import { ChevronDownIcon } from "lucide-react"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"

const FAQ = [
  { q: "Can I change plans later?", a: "Yes. The new price starts at your next bill." },
  { q: "Do you offer refunds?", a: "Within 30 days, for any reason." },
  { q: "Where is my data kept?", a: "In the region you pick when you sign up." },
]

export default function CollapsibleFaqDemo() {
  return (
    <div className="w-full max-w-md divide-y rounded-lg border">
      {FAQ.map((f, i) => (
        <Collapsible key={f.q} defaultOpen={i === 0} className="group">
          <CollapsibleTrigger className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left text-sm font-medium text-heading">
            {f.q}
            <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform ease-in-out group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent className="px-4 pb-3 text-sm">{f.a}</CollapsibleContent>
        </Collapsible>
      ))}
    </div>
  )
}
