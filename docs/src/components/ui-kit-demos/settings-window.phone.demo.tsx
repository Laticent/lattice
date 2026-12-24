import { useState } from "react"
import { type SettingsGroup, SettingsSectionTitle, SettingsWindow } from "@/components/ui/settings-window"

const GROUPS: SettingsGroup[] = [
  {
    label: "Device",
    sections: [
      { id: "dev-display", label: "Display" },
      { id: "dev-sound", label: "Sound", status: { text: "Muted" } },
    ],
  },
]

export default function SettingsWindowPhoneDemo() {
  const [open, setOpen] = useState<string | null>(null)
  const section = GROUPS[0].sections.find((s) => s.id === open)
  return (
    <div className="h-72 w-full max-w-xs overflow-hidden rounded-lg border bg-background">
      <SettingsWindow title="Device Settings" groups={GROUPS} value={open} onValueChange={setOpen} phone>
        {section ? (
          <>
            <SettingsSectionTitle>{section.label}</SettingsSectionTitle>
            <p className="text-sm">Back returns to the list and to the row you came from.</p>
          </>
        ) : null}
      </SettingsWindow>
    </div>
  )
}
