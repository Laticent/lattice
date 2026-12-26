import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const FIELDS = [
  { id: "sel-small", label: "Small", size: "sm", value: "utc" },
  { id: "sel-default", label: "Default", size: "default", value: "utc" },
  { id: "sel-empty", label: "Nothing Chosen", size: "default" },
  { id: "sel-off", label: "Disabled", size: "default", value: "utc", disabled: true },
  { id: "sel-bad", label: "Error", size: "default", error: "Pick a time zone." },
] as const

export default function SelectStatesDemo() {
  return (
    <div className="grid w-full max-w-xl gap-4 sm:grid-cols-2">
      {FIELDS.map((f) => (
        <div key={f.id} className="grid content-start gap-2">
          <Label htmlFor={f.id}>{f.label}</Label>
          <Select defaultValue={"value" in f ? f.value : undefined} disabled={"disabled" in f}>
            <SelectTrigger
              id={f.id}
              size={f.size}
              className="w-full"
              aria-invalid={"error" in f}
              aria-describedby={"error" in f ? `${f.id}-error` : undefined}
            >
              <SelectValue placeholder="Pick a time zone" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="utc">UTC</SelectItem>
              <SelectItem value="cet">Central Europe</SelectItem>
              <SelectItem value="est">New York</SelectItem>
            </SelectContent>
          </Select>
          {"error" in f ? (
            <p id={`${f.id}-error`} className="text-sm text-destructive">
              {f.error}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  )
}
