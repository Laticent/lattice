/** The home page's tiles for Move around and Open on top (groups.json). */

import { EllipsisIcon, FolderIcon, MenuIcon, PlusIcon, SearchIcon, SettingsIcon } from "lucide-react"
import { type ComponentType, useId, useState } from "react"
import { toast } from "sonner"
import { AppMenu } from "@/components/ui/app-menu"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { HelpTip } from "@/components/ui/help-tip"
import { Label } from "@/components/ui/label"
import { PillTabs } from "@/components/ui/pill-tabs"
import { SettingsSectionTitle, SettingsWindow } from "@/components/ui/settings-window"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { Tip } from "@/components/ui/tooltip"
import { usePhone } from "@/components/ui/use-phone"
import KeptDemo from "./persistent-surface.demo"
import { FileMenu, Files, Path, Share } from "./pieces"

function Palette() {
  return (
    <Command label="Commands" className="h-auto w-full max-w-72 rounded-lg border">
      <CommandInput placeholder="Type a command" />
      <CommandList>
        <CommandEmpty>No command matches.</CommandEmpty>
        <CommandItem onSelect={() => toast("New Project")}>
          <PlusIcon /> New Project
        </CommandItem>
        <CommandItem onSelect={() => toast("Files")}>
          <FolderIcon /> Open Files
        </CommandItem>
        <CommandItem onSelect={() => toast("Settings")}>
          <SettingsIcon /> Settings
        </CommandItem>
      </CommandList>
    </Command>
  )
}

const SECTIONS = [{ label: "Account", sections: [{ id: "profile", label: "Profile" }, { id: "mail", label: "Mail" }, { id: "sharing", label: "Sharing" }] }]

function Settings() {
  const id = useId()
  const [open, setOpen] = useState<string | null>(null)
  const section = SECTIONS.flatMap((g) => g.sections).find((s) => s.id === open)
  // Its phone shape at any width: a list, then a section with Back. A tile is as narrow as a phone.
  return (
    <div className="h-60 w-full overflow-hidden rounded-lg border bg-background">
      <SettingsWindow className="h-full" groups={SECTIONS} value={open} onValueChange={setOpen} phone>
        {section ? (
          <>
            <SettingsSectionTitle>{section.label}</SettingsSectionTitle>
            <div className="flex items-center gap-3">
              <Switch id={id} defaultChecked />
              <Label htmlFor={id}>Turned on</Label>
            </div>
          </>
        ) : null}
      </SettingsWindow>
    </div>
  )
}

function Menu() {
  const phone = usePhone()
  const say = (what: string) => () => toast(what)
  return (
    <AppMenu
      phone={phone}
      align="start"
      trigger={
        <Button variant="outline">
          <MenuIcon /> Menu
        </Button>
      }
      groups={[
        {
          rows: [
            { id: "new", label: "New Project", icon: <PlusIcon />, shortcut: "Ctrl N", onSelect: say("New Project") },
            { id: "recent", label: "Open Recent", icon: <FolderIcon />, rows: [{ id: "q3", label: "Q3 report", onSelect: say("Q3 report") }] },
          ],
        },
        { rows: [{ id: "settings", label: "Settings", icon: <SettingsIcon />, onSelect: say("Settings") }] },
      ]}
    />
  )
}

const RANGES = [{ value: "week", label: "Week" }, { value: "month", label: "Month" }, { value: "year", label: "Year" }]

function Range() {
  const [range, setRange] = useState("week")
  return <PillTabs tabs={RANGES} value={range} onValueChange={setRange} ariaLabel="Range" />
}

function Ask() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">Delete Project</Button>
      </DialogTrigger>
      <DialogContent alert showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Delete this project?</DialogTitle>
          <DialogDescription>Its files go with it. This cannot be undone.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Keep It</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button variant="destructive">Delete</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Side() {
  const id = useId()
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline">Page Settings</Button>
      </SheetTrigger>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>Page Settings</SheetTitle>
          <SheetDescription>Changes apply to this page only.</SheetDescription>
        </SheetHeader>
        <div className="flex items-center gap-3 px-4">
          <Switch id={id} defaultChecked />
          <Label htmlFor={id}>Show the page number</Label>
        </div>
        <SheetFooter>
          <SheetClose asChild>
            <Button>Done</Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

export const MOVE_OPEN: Record<string, ComponentType> = {
  command: Palette,
  tabs: Files,
  "dropdown-menu": () => (
    <FileMenu>
      <Button variant="outline">
        File Actions <EllipsisIcon />
      </Button>
    </FileMenu>
  ),
  "settings-window": Settings,
  breadcrumb: Path,
  "app-menu": Menu,
  "pill-tabs": Range,
  dialog: Ask,
  popover: Share,
  sonner: () => (
    <Button variant="outline" onClick={() => toast("Project saved")}>
      Save, Then Say So
    </Button>
  ),
  tooltip: () => (
    <Tip label="Search">
      <Button variant="outline" size="icon" aria-label="Search">
        <SearchIcon />
      </Button>
    </Tip>
  ),
  sheet: Side,
  "help-tip": () => (
    <div className="flex items-center gap-2 text-sm">
      Margin
      <HelpTip label="What Margin Means">Profit as a share of revenue.</HelpTip>
    </div>
  ),
  "persistent-surface": KeptDemo,
}
