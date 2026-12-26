import { BookOpenIcon, FileTextIcon, KeyboardIcon, MenuIcon, PlusIcon, SettingsIcon } from "lucide-react"
import { useState } from "react"
import { AppMenu } from "@/components/ui/app-menu"
import { Button } from "@/components/ui/button"
import { usePhone } from "@/components/ui/use-phone"

export default function AppMenuDemo() {
  const phone = usePhone()
  const [last, setLast] = useState("nothing yet")
  return (
    <div className="flex flex-col items-center gap-3">
      <AppMenu
        phone={phone}
        align="start"
        trigger={
          <Button variant="outline" size="icon" aria-label="Menu">
            <MenuIcon />
          </Button>
        }
        groups={[
          {
            rows: [
              { id: "new", label: "New Project", icon: <PlusIcon />, shortcut: "Ctrl N", onSelect: () => setLast("New Project") },
              {
                id: "open",
                label: "Open Recent",
                icon: <FileTextIcon />,
                rows: [
                  { id: "q3", label: "Q3 report", onSelect: () => setLast("Q3 report") },
                  { id: "plan", label: "2027 plan", onSelect: () => setLast("2027 plan") },
                ],
              },
            ],
          },
          {
            label: "Help",
            rows: [
              { id: "guide", label: "Guide", icon: <BookOpenIcon />, onSelect: () => setLast("Guide") },
              { id: "keys", label: "Keyboard Shortcuts", icon: <KeyboardIcon />, onSelect: () => setLast("Keyboard Shortcuts") },
            ],
          },
          { rows: [{ id: "settings", label: "Settings", icon: <SettingsIcon />, onSelect: () => setLast("Settings") }] },
        ]}
      />
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Last chosen: {last}
      </p>
    </div>
  )
}
