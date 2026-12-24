import { useState } from "react"
import { Input } from "@/components/ui/input"
import { type SettingsGroup, SettingsSectionTitle, SettingsWindow } from "@/components/ui/settings-window"
import { usePhone } from "@/components/ui/use-phone"

const GROUPS: SettingsGroup[] = [
  { label: "You", sections: [{ id: "you-profile", label: "Profile" }, { id: "you-alerts", label: "Notifications" }] },
  { label: "Workspace", sections: [{ id: "ws-members", label: "Members" }, { id: "ws-billing", label: "Billing" }] },
]

export default function SettingsWindowSearchDemo() {
  const phone = usePhone()
  const [open, setOpen] = useState<string | null>(phone ? null : "you-profile")
  const [query, setQuery] = useState("")
  const groups = GROUPS.map((g) => ({
    ...g,
    sections: g.sections.filter((s) => s.label.toLowerCase().includes(query.trim().toLowerCase())),
  })).filter((g) => g.sections.length)
  const section = GROUPS.flatMap((g) => g.sections).find((s) => s.id === open)
  return (
    <div className="h-104 w-full max-w-xl overflow-hidden rounded-lg border bg-background">
      <SettingsWindow
        className="h-full"
        title="Preferences"
        groups={groups}
        value={open}
        onValueChange={setOpen}
        phone={phone}
        search={<Input type="search" aria-label="Search preferences" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />}
        empty={<p className="px-2.5 py-2 text-sm text-muted-foreground">No setting matches.</p>}
      >
        {section ? (
          <>
            <SettingsSectionTitle>{section.label}</SettingsSectionTitle>
            <p className="text-sm">The {section.label.toLowerCase()} settings go here.</p>
          </>
        ) : null}
      </SettingsWindow>
    </div>
  )
}
