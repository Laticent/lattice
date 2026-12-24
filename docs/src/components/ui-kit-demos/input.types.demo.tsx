import { Grid } from "@/components/ui/grid"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const TYPES = [
  { type: "search", label: "Search", placeholder: "Find a customer" },
  { type: "password", label: "Password", placeholder: "At least 12 characters" },
  { type: "number", label: "Quantity", placeholder: "0" },
  { type: "tel", label: "Phone", placeholder: "555 0142" },
  { type: "date", label: "Start date", placeholder: undefined },
  { type: "file", label: "Attachment", placeholder: undefined },
]

export default function InputTypesDemo() {
  return (
    <Grid min="14rem" gap="4" className="w-full max-w-xl">
      {TYPES.map((t) => (
        <div key={t.type} className="grid gap-2">
          <Label htmlFor={`input-${t.type}`}>{t.label}</Label>
          <Input id={`input-${t.type}`} type={t.type} placeholder={t.placeholder} autoComplete="off" />
        </div>
      ))}
    </Grid>
  )
}
