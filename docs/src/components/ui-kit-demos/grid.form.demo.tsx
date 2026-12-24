import { Grid } from "@/components/ui/grid"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export default function GridFormDemo() {
  return (
    <Grid min="12rem" gap="4" className="w-full max-w-lg">
      <div className="grid gap-2">
        <Label htmlFor="grid-first">First name</Label>
        <Input id="grid-first" autoComplete="off" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="grid-last">Last name</Label>
        <Input id="grid-last" autoComplete="off" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="grid-city">City</Label>
        <Input id="grid-city" autoComplete="off" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="grid-post">Postal code</Label>
        <Input id="grid-post" autoComplete="off" />
      </div>
    </Grid>
  )
}
