import { Stack, type StackGap } from "@/components/ui/stack"

const GAPS: StackGap[] = ["0", "0.5", "1", "1.5", "2", "2.5", "3", "4", "6", "8"]

export default function StackGapsDemo() {
  return (
    <div className="grid w-full max-w-xl gap-x-8 gap-y-3 sm:grid-cols-2">
      {GAPS.map((gap) => (
        <Stack key={gap} direction="row" gap="3">
          <span className="w-14 text-sm text-muted-foreground tabular-nums">gap={gap}</span>
          <Stack direction="row" gap={gap}>
            <div className="size-6 rounded-sm bg-primary" />
            <div className="size-6 rounded-sm bg-primary" />
            <div className="size-6 rounded-sm bg-primary" />
          </Stack>
        </Stack>
      ))}
    </div>
  )
}
