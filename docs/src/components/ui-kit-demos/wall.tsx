/**
 * The kit site's home page: every UI component, small and working, by name (`WALL`), and the six little pictures on the
 * group tiles (`CHIPS`). Each is a real part from components/ui, never a drawing of one.
 */

import { BoldIcon, EllipsisIcon, FolderIcon, ItalicIcon, MenuIcon, PlusIcon, SearchIcon, SettingsIcon, UnderlineIcon } from "lucide-react"
import { type ComponentType, useId, useState } from "react"
import { toast } from "sonner"
import { AppMenu } from "@/components/ui/app-menu"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Container } from "@/components/ui/container"
import {
  DIALOG_BOX,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { FireOnceButton } from "@/components/ui/fire-once-button"
import { Grid } from "@/components/ui/grid"
import { HelpTip } from "@/components/ui/help-tip"
import { Input } from "@/components/ui/input"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Label } from "@/components/ui/label"
import { PersistentSurface } from "@/components/ui/persistent-surface"
import { PillTabs } from "@/components/ui/pill-tabs"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { SettingsSectionTitle, SettingsWindow } from "@/components/ui/settings-window"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Slider } from "@/components/ui/slider"
import { Stack } from "@/components/ui/stack"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { TitleRuns } from "@/components/ui/title-runs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Toolbar } from "@/components/ui/toolbar"
import { Tip } from "@/components/ui/tooltip"
import { usePhone } from "@/components/ui/use-phone"
import { FIELD, FileMenu, Files, PageNumbers, Path, Regions, Share, Zone } from "./pieces"

const block = "block rounded-sm bg-primary"

function Once() {
  const [round, setRound] = useState(0)
  const [sent, setSent] = useState(false)
  return (
    <FireOnceButton
      key={round}
      className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-(--ctl-disabled-opacity)"
      onClick={() => {
        setSent(true)
        setTimeout(() => {
          setSent(false)
          setRound((n) => n + 1)
        }, 1800)
      }}
    >
      {sent ? "Sent once" : "Send the invoice"}
    </FireOnceButton>
  )
}

function Bar() {
  return (
    <Toolbar aria-label="Text style" className="w-auto">
      {([["Bold", BoldIcon], ["Italic", ItalicIcon], ["Underline", UnderlineIcon]] as const).map(([name, Icon]) => (
        <Button key={name} variant="ghost" size="icon-sm" aria-label={name}>
          <Icon />
        </Button>
      ))}
      <Separator orientation="vertical" className="h-5" />
      <Button variant="ghost" size="sm">
        <PlusIcon /> Add
      </Button>
    </Toolbar>
  )
}

function Field() {
  const id = useId()
  return (
    <div className={FIELD}>
      <Label htmlFor={id}>Project name</Label>
      <Input id={id} defaultValue="Q3 report" />
    </div>
  )
}

function Radios() {
  const id = useId()
  return (
    <RadioGroup defaultValue="pdf" aria-label="Export as" className="grid gap-3">
      {[["pdf", "PDF"], ["docx", "Word"], ["png", "Images"]].map(([value, label]) => (
        <div key={value} className="flex items-center gap-2">
          <RadioGroupItem variant="radio" value={value} id={id + value} />
          <Label htmlFor={id + value}>{label}</Label>
        </div>
      ))}
    </RadioGroup>
  )
}

function Check() {
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} defaultChecked />
      <Label htmlFor={id}>Include comments</Label>
    </div>
  )
}

function Zoom() {
  const [zoom, setZoom] = useState(120)
  return (
    <div className="grid w-full max-w-60 gap-3">
      <div className="flex justify-between text-sm">
        <span>Zoom</span>
        <span className="tabular-nums">{zoom}%</span>
      </div>
      <Slider aria-label="Zoom" min={50} max={200} step={10} value={zoom} onValueChange={setZoom} />
    </div>
  )
}

function View() {
  const [view, setView] = useState("grid")
  return (
    <ToggleGroup type="single" variant="segment" value={view} onValueChange={(v) => v && setView(v)} aria-label="View">
      <ToggleGroupItem variant="segment" value="grid">Grid</ToggleGroupItem>
      <ToggleGroupItem variant="segment" value="list">List</ToggleGroupItem>
      <ToggleGroupItem variant="segment" value="outline">Outline</ToggleGroupItem>
    </ToggleGroup>
  )
}

function Named() {
  const id = useId()
  return (
    <div className="flex items-center gap-3">
      <Label htmlFor={id}>Project name</Label>
      <Input id={id} className="w-32" />
    </div>
  )
}

function Palette() {
  return (
    <Command label="Commands" className="h-auto w-full max-w-72 rounded-lg border">
      <CommandInput placeholder="Type a command" />
      <CommandList>
        <CommandEmpty>No command matches.</CommandEmpty>
        <CommandItem onSelect={() => toast("New project")}>
          <PlusIcon /> New project
        </CommandItem>
        <CommandItem onSelect={() => toast("Files")}>
          <FolderIcon /> Open files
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
            { id: "new", label: "New project", icon: <PlusIcon />, shortcut: "Ctrl N", onSelect: say("New project") },
            { id: "recent", label: "Open recent", icon: <FolderIcon />, rows: [{ id: "q3", label: "Q3 report", onSelect: say("Q3 report") }] },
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
        <Button variant="outline">Delete project</Button>
      </DialogTrigger>
      <DialogContent alert showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Delete this project?</DialogTitle>
          <DialogDescription>Its files go with it. This cannot be undone.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Keep it</Button>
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
        <Button variant="outline">Page settings</Button>
      </SheetTrigger>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>Page settings</SheetTitle>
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

function Kept() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Add a file
      </Button>
      <PersistentSurface open={open} onOpenChange={setOpen} className={DIALOG_BOX}>
        <DialogTitle className="text-lg font-semibold text-heading">Add a file</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Type, close this, open it again. Your text is still here.</DialogDescription>
        <Input aria-label="Search files" placeholder="Try “invoice”" />
        <div className="flex justify-end">
          <DialogClose asChild>
            <Button variant="outline">Close</Button>
          </DialogClose>
        </div>
      </PersistentSurface>
    </>
  )
}

function More() {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="grid w-full max-w-60 gap-2 text-sm">
      <CollapsibleTrigger asChild>
        <Button variant="outline" size="sm" className="justify-self-start">
          {open ? "Hide" : "Show"} 3 files
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-1">
        <span>Cover</span>
        <span>Summary</span>
        <span>Notes</span>
      </CollapsibleContent>
    </Collapsible>
  )
}

const cells = (n: number) => Array.from({ length: n }, (_, i) => i)

export const WALL: Record<string, ComponentType> = {
  button: () => (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <Button>Save</Button>
      <Button variant="outline">Cancel</Button>
      <Button variant="ghost">Skip</Button>
    </div>
  ),
  "fire-once-button": Once,
  toolbar: Bar,
  input: Field,
  select: Zone,
  "radio-group": Radios,
  checkbox: Check,
  switch: PageNumbers,
  slider: Zoom,
  "toggle-group": View,
  textarea: () => <Textarea aria-label="Note" className="max-w-60" rows={3} defaultValue="The board asks for the margin next." />,
  label: Named,
  command: Palette,
  tabs: Files,
  "dropdown-menu": () => (
    <FileMenu>
      <Button variant="outline">
        File actions <EllipsisIcon />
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
      Save, then say so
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
      <HelpTip label="What margin means">Profit as a share of revenue.</HelpTip>
    </div>
  ),
  "persistent-surface": Kept,
  table: Regions,
  card: () => (
    <Card className="w-full max-w-60 gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle>Q3 report</CardTitle>
        <CardDescription>Edited two hours ago</CardDescription>
      </CardHeader>
      <CardContent className="px-4 text-sm">Revenue grew 14%.</CardContent>
    </Card>
  ),
  badge: () => (
    <div className="flex flex-wrap gap-2">
      <Badge>New</Badge>
      <Badge variant="secondary">Draft</Badge>
      <Badge variant="outline">Shared</Badge>
    </div>
  ),
  collapsible: More,
  kbd: () => (
    <KbdGroup>
      <Kbd>Ctrl</Kbd>
      <Kbd>K</Kbd>
    </KbdGroup>
  ),
  separator: () => (
    <div className="grid w-full max-w-40 gap-2 text-sm">
      Profile
      <Separator />
      Mail
    </div>
  ),
  "title-runs": () => (
    <span className="text-lg text-heading">
      <TitleRuns runs={[{ t: "Revenue grew " }, { t: "14%", m: ["mark"] }]} />
    </span>
  ),
  stack: () => (
    <Stack gap="2" className="w-40">
      {cells(3).map((i) => (
        <span key={i} className={`${block} h-6`} />
      ))}
    </Stack>
  ),
  grid: () => (
    <Grid cols={3} gap="2" className="w-48">
      {cells(6).map((i) => (
        <span key={i} className={`${block} h-9`} />
      ))}
    </Grid>
  ),
  container: () => (
    <div className="w-full max-w-60 rounded-md border border-dashed">
      <Container size="sm">
        <span className={`${block} h-20 rounded-none`} />
      </Container>
    </div>
  ),
  resizable: () => (
    <ResizablePanelGroup orientation="horizontal" className="w-full max-w-60 rounded-lg border text-sm" style={{ height: "7rem" }}>
      <ResizablePanel defaultSize="40%" minSize="25%">
        <div className="grid h-full place-items-center">Files</div>
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel defaultSize="60%" minSize="25%">
        <div className="grid h-full place-items-center">Page</div>
      </ResizablePanel>
    </ResizablePanelGroup>
  ),
  "scroll-area": () => (
    <ScrollArea className="h-28 w-full max-w-48 rounded-md border">
      <div className="grid p-1">
        {["January", "February", "March", "April", "May", "June", "July", "August"].map((m) => (
          <Button key={m} variant="ghost" size="sm" className="justify-start">
            {m}
          </Button>
        ))}
      </div>
    </ScrollArea>
  ),
}

/** One small picture per group (groups.json), for the tiles at the top of the page. Shown, never pressed. */
export const CHIPS: Record<string, ComponentType> = {
  press: () => <Button>Save</Button>,
  fill: () => <Switch defaultChecked aria-label="On" />,
  move: () => (
    <Tabs defaultValue="files">
      <TabsList>
        <TabsTrigger value="files">Files</TabsTrigger>
        <TabsTrigger value="notes">Notes</TabsTrigger>
      </TabsList>
    </Tabs>
  ),
  top: () => <span className="rounded-md border bg-popover px-3 py-2 text-sm font-medium text-heading shadow-lg">Project saved</span>,
  read: () => <Badge>New</Badge>,
  arrange: () => (
    <Grid cols={3} gap="1" className="w-16">
      {cells(6).map((i) => (
        <span key={i} className={`${block} h-3.5 rounded-xs`} />
      ))}
    </Grid>
  ),
}
