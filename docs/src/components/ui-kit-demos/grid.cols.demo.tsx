import { Grid, type GridCols } from "@/components/ui/grid"

const COUNTS: GridCols[] = [2, 3, 4]

export default function GridColsDemo() {
  return (
    <div className="flex w-full flex-col gap-5">
      {COUNTS.map((cols) => (
        <div key={cols} className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">cols={cols}</p>
          <Grid cols={cols} gap="2">
            {Array.from({ length: cols }, (_, i) => i + 1).map((n) => (
              <div key={n} className="rounded-md bg-accent-soft py-3 text-center text-sm">
                {n}
              </div>
            ))}
          </Grid>
        </div>
      ))}
    </div>
  )
}
