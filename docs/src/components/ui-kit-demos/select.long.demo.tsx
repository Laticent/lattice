import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`)

export default function SelectLongDemo() {
  return (
    <Select defaultValue="09:00">
      <SelectTrigger aria-label="Send at" className="w-36 tabular-nums">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="tabular-nums">
        {HOURS.map((h) => (
          <SelectItem key={h} value={h}>
            {h}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
