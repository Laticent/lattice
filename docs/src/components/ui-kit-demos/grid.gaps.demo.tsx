import { Grid } from "@/components/ui/grid"
import type { StackGap } from "@/components/ui/stack"

const GAPS: StackGap[] = ["0", "0.5", "1", "1.5", "2", "2.5", "3", "4", "6", "8"]

export default function GridGapsDemo() {
  return (
    <div className="grid w-full grid-cols-2 gap-6 sm:grid-cols-5">
      {GAPS.map((gap) => (
        <div key={gap} className="flex flex-col gap-2">
          <span className="text-sm text-muted-foreground tabular-nums">gap={gap}</span>
          <Grid cols={2} gap={gap}>
            {["a", "b", "c", "d"].map((cell) => (
              <div key={cell} className="h-7 rounded-sm bg-primary" />
            ))}
          </Grid>
        </div>
      ))}
    </div>
  )
}
