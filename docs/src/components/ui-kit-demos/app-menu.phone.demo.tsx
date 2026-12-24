import { FolderIcon, MenuIcon, SettingsIcon } from "lucide-react"
import { AppMenu } from "@/components/ui/app-menu"
import { Button } from "@/components/ui/button"

export default function AppMenuPhoneDemo() {
  return (
    <AppMenu
      phone
      trigger={
        <Button variant="outline">
          <MenuIcon /> Open the Drawer
        </Button>
      }
      groups={[
        {
          rows: [
            {
              id: "projects",
              label: "Projects",
              icon: <FolderIcon />,
              rows: [
                { id: "website", label: "Website" },
                { id: "mobile", label: "Mobile App" },
              ],
            },
            { id: "prefs", label: "Settings", icon: <SettingsIcon /> },
          ],
        },
      ]}
    />
  )
}
