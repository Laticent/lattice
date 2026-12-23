import { CreditCardIcon, UserIcon, UsersIcon } from "lucide-react"
import { useState } from "react"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"

export default function CommandInlineDemo() {
  const [picked, setPicked] = useState("none")
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <Command label="Go to a page" className="h-auto rounded-lg border">
        <CommandInput placeholder="Go to a page" />
        <CommandList>
          <CommandEmpty>No page matches.</CommandEmpty>
          <CommandGroup heading="Account">
            <CommandItem onSelect={() => setPicked("Profile")} description="Your name, photo and email">
              <UserIcon /> Profile
            </CommandItem>
            <CommandItem onSelect={() => setPicked("Team")} description="Members and their roles">
              <UsersIcon /> Team
            </CommandItem>
            <CommandItem disabled>
              <CreditCardIcon /> Billing (owners only)
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Picked: {picked}
      </p>
    </div>
  )
}
