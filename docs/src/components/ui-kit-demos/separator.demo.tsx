import { Separator } from "@/components/ui/separator"

export default function SeparatorDemo() {
  return (
    <div className="w-full max-w-sm">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold text-heading">Q3 review</h3>
        <p className="text-sm text-muted-foreground">Board meeting, 14 October</p>
      </div>
      <Separator className="my-4" />
      <div className="flex h-5 items-center gap-4 text-sm">
        <span>18 slides</span>
        <Separator orientation="vertical" className="h-5" />
        <span>Cuoio palette</span>
        <Separator orientation="vertical" className="h-5" />
        <span>PDF</span>
      </div>
    </div>
  )
}
