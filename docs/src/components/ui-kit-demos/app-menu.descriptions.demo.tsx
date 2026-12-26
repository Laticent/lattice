import { MenuIcon } from "lucide-react"
import { AppMenu } from "@/components/ui/app-menu"
import { Button } from "@/components/ui/button"
import { usePhone } from "@/components/ui/use-phone"

export default function AppMenuDescriptionsDemo() {
  const phone = usePhone()
  return (
    <AppMenu
      phone={phone}
      align="end"
      label="Tours"
      trigger={
        <Button variant="outline">
          <MenuIcon /> Tours
        </Button>
      }
      groups={[
        {
          rows: [
            { id: "basics", label: "The Basics", description: "Create a project and invite your team" },
            { id: "reports", label: "Reports", description: "Build one from your own data" },
          ],
        },
      ]}
    />
  )
}
