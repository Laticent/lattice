import { AppMenu } from "@/components/ui/app-menu"
import { Button } from "@/components/ui/button"
import { usePhone } from "@/components/ui/use-phone"

const ALIGNS = ["start", "center", "end"] as const

export default function AppMenuAlignDemo() {
  const phone = usePhone()
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {ALIGNS.map((align) => (
        <AppMenu
          key={align}
          phone={phone}
          align={align}
          trigger={<Button variant="outline" className="capitalize">{align}</Button>}
          groups={[
            {
              rows: [
                { id: "inbox", label: "Inbox" },
                { id: "calendar", label: "Calendar" },
                { id: "contacts", label: "Contacts" },
              ],
            },
          ]}
        />
      ))}
    </div>
  )
}
