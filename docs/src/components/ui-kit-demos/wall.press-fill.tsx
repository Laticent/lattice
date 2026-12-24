/** The home page's tiles for Press and Fill in (groups.json). */

import { BoldIcon, ItalicIcon, PlusIcon, UnderlineIcon } from "lucide-react"
import { type ComponentType, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { FireOnceButton } from "@/components/ui/fire-once-button"
import { Grid } from "@/components/ui/grid"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Separator } from "@/components/ui/separator"
import { Slider } from "@/components/ui/slider"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Toolbar } from "@/components/ui/toolbar"
import { FIELD, PageNumbers, Zone } from "./pieces"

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

export const PRESS_FILL: Record<string, ComponentType> = {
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
}
