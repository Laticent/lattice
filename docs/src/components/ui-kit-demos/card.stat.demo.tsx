import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card"
import { Grid } from "@/components/ui/grid"

const STATS = [
  { label: "Active users", value: "8,214", note: "Up 6% this week" },
  { label: "Open tickets", value: "37", note: "Down 12 since Monday" },
]

export default function CardStatDemo() {
  return (
    <Grid min="12rem" gap="4" className="w-full max-w-xl">
      {STATS.map((s) => (
        <Card key={s.label} className="gap-2 py-5">
          <CardHeader>
            <CardDescription>{s.label}</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-heading tabular-nums">{s.value}</p>
            <p className="text-sm text-muted-foreground">{s.note}</p>
          </CardContent>
        </Card>
      ))}
    </Grid>
  )
}
