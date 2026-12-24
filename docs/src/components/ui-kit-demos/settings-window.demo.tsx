import { useState } from "react"
import { Label } from "@/components/ui/label"
import { type SettingsGroup, SettingsSectionTitle, SettingsWindow } from "@/components/ui/settings-window"
import { Switch } from "@/components/ui/switch"
import { usePhone } from "@/components/ui/use-phone"

const GROUPS: SettingsGroup[] = [
  {
    label: "Account",
    sections: [
      { id: "profile", label: "Profile" },
      { id: "mail", label: "Mail", status: { text: "Not connected", tone: "warn" } },
    ],
  },
  { label: "Projects", sections: [{ id: "export", label: "Export" }, { id: "sharing", label: "Sharing" }] },
]

export default function SettingsWindowDemo() {
  const phone = usePhone()
  const [open, setOpen] = useState<string | null>(phone ? null : "export")
  const section = GROUPS.flatMap((g) => g.sections).find((s) => s.id === open)
  return (
    <div className="h-80 w-full max-w-xl overflow-hidden rounded-lg border bg-background">
      <SettingsWindow className="h-full" groups={GROUPS} value={open} onValueChange={setOpen} phone={phone}>
        {section ? (
          <>
            <SettingsSectionTitle>{section.label}</SettingsSectionTitle>
            <div className="flex items-center gap-3">
              <Switch id={`${section.id}-on`} defaultChecked />
              <Label htmlFor={`${section.id}-on`}>Use for every new project</Label>
            </div>
          </>
        ) : null}
      </SettingsWindow>
    </div>
  )
}
