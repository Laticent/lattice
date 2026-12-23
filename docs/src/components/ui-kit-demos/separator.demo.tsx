import { Separator } from "@/components/ui/separator"

export default function SeparatorDemo() {
  return (
    <div className="w-full max-w-sm">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold text-heading">Q3 report</h3>
        <p className="text-sm text-muted-foreground">Finance team, 14 October</p>
      </div>
      <Separator className="my-4" />
      <div className="flex h-5 items-center gap-4 text-sm">
        <span>18 pages</span>
        <Separator orientation="vertical" className="h-5" />
        <span>2.4 MB</span>
        <Separator orientation="vertical" className="h-5" />
        <span>PDF</span>
      </div>
    </div>
  )
}
