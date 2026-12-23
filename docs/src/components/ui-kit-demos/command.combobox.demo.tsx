import { CheckIcon, ChevronsUpDownIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

const CITIES = ["Amsterdam", "Berlin", "Copenhagen", "Dublin", "Lisbon", "Madrid", "Nairobi", "Oslo", "Toronto"]

export default function CommandComboboxDemo() {
  const [open, setOpen] = useState(false)
  const [city, setCity] = useState("")
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" aria-label={`City: ${city || "Pick a city"}`} className="w-56 justify-between font-normal">
          {city || "Pick a city"} <ChevronsUpDownIcon className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-0" aria-label="Pick a city">
        <Command label="Search cities">
          <CommandInput placeholder="Search cities" />
          <CommandList>
            <CommandEmpty>No city matches.</CommandEmpty>
            {CITIES.map((c) => (
              <CommandItem
                key={c}
                onSelect={() => {
                  setCity(c)
                  setOpen(false)
                }}
              >
                {c}
                {c === city ? <CheckIcon className="ml-auto" /> : null}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
