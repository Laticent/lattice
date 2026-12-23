import { FileTextIcon, PaletteIcon, PlusIcon, SettingsIcon, Share2Icon } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command"
import { Kbd, KbdGroup } from "@/components/ui/kbd"

export default function CommandDemo() {
  const [open, setOpen] = useState(false)
  const [last, setLast] = useState("nothing yet")

  // Ctrl+K (Cmd+K on a Mac) opens the palette from anywhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])

  const run = (what: string) => {
    setLast(what)
    setOpen(false)
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <Button variant="outline" onClick={() => setOpen(true)}>
        Open the palette
        <KbdGroup>
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </Button>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Last command: {last}
      </p>
      <CommandDialog open={open} onOpenChange={setOpen} title="Command palette">
        <CommandInput placeholder="Type a command or search" />
        <CommandList>
          <CommandEmpty>No command matches.</CommandEmpty>
          <CommandGroup heading="Project">
            <CommandItem onSelect={() => run("New project")}>
              <PlusIcon /> New project
              <CommandShortcut>Ctrl N</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => run("Share")}>
              <Share2Icon /> Share
              <CommandShortcut>F5</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => run("Export PDF")}>
              <FileTextIcon /> Export PDF
            </CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Look">
            <CommandItem onSelect={() => run("Change theme")}>
              <PaletteIcon /> Change theme
            </CommandItem>
            <CommandItem onSelect={() => run("Settings")}>
              <SettingsIcon /> Settings
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  )
}
