import { Stack, type StackAlign, type StackJustify } from "@/components/ui/stack"

const ALIGN: StackAlign[] = ["start", "center", "end", "stretch", "baseline"]
const JUSTIFY: StackJustify[] = ["start", "center", "end", "between"]
const BOX = "rounded-sm bg-accent-soft px-2 py-1 text-sm"

export default function StackAlignDemo() {
  return (
    <Stack gap="6" className="w-full">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {ALIGN.map((align) => (
          <Stack key={align} gap="1">
            <span className="text-xs text-muted-foreground">align={align}</span>
            <Stack direction="row" gap="1" align={align} className="h-20 rounded-md border border-dashed p-1.5">
              <div className={BOX}>A</div>
              <div className={`${BOX} pt-4 text-lg`}>B</div>
            </Stack>
          </Stack>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {JUSTIFY.map((justify) => (
          <Stack key={justify} gap="1">
            <span className="text-xs text-muted-foreground">justify={justify}</span>
            <Stack direction="row" gap="1" justify={justify} className="rounded-md border border-dashed p-1.5">
              <div className={BOX}>A</div>
              <div className={BOX}>B</div>
            </Stack>
          </Stack>
        ))}
      </div>
    </Stack>
  )
}
