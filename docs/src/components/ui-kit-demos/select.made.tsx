import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select"

/** The select with its list below the field, not over it, so the page's picture shows both. */
export default function SelectMade() {
  return (
    <Select defaultValue="rome">
      <SelectTrigger aria-label="Time Zone" className="w-60">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        <SelectGroup>
          <SelectLabel>Europe</SelectLabel>
          <SelectItem value="rome">Rome</SelectItem>
          <SelectItem value="berlin">Berlin</SelectItem>
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>Asia</SelectLabel>
          <SelectItem value="tokyo">Tokyo</SelectItem>
          <SelectItem value="seoul">Seoul</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
