import { useState } from "react"
import { Label } from "@/components/ui/label"
import { SettingsSectionTitle, SettingsWindow } from "@/components/ui/settings-window"
import { Switch } from "@/components/ui/switch"

const GROUPS = [
  { label: "Account", sections: [{ id: "profile", label: "Profile" }, { id: "mail", label: "Mail" }] },
  { label: "Projects", sections: [{ id: "export", label: "Export" }, { id: "sharing", label: "Sharing" }] },
]

/** The window in its wide shape at any width, made smaller where there is no room for it. */
export default function SettingsWindowMade() {
  const [open, setOpen] = useState<string | null>("export")
  return (
    <div className="h-72 w-xl overflow-hidden rounded-lg border bg-background" style={{ zoom: Math.min(1, innerWidth / 690) }}>
      <SettingsWindow className="h-full" groups={GROUPS} value={open} onValueChange={setOpen} phone={false}>
        <SettingsSectionTitle>Export</SettingsSectionTitle>
        <div className="flex items-center gap-3">
          <Switch id="made-on" defaultChecked />
          <Label htmlFor="made-on">Use for every new project</Label>
        </div>
      </SettingsWindow>
    </div>
  )
}
