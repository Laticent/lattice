import { Button } from "@/components/ui/button"
import { Which } from "./which"

export default function ButtonWhich() {
  return (
    <Which
      rows={[
        [<Button key="1">Save</Button>, "Primary", "The one thing most people came to do. Use one per view."],
        [<Button key="2" variant="outline">Cancel</Button>, "Outline", "The other choice, beside a primary."],
        [<Button key="3" variant="secondary">Duplicate</Button>, "Secondary", "A quieter choice on a plain page. On a card, use outline."],
        [<Button key="4" variant="ghost">Bold</Button>, "Ghost", "Many actions in a tight row, like a toolbar."],
        [<Button key="5" variant="link">Learn more</Button>, "Link", "An action inside a sentence."],
        [<Button key="6" variant="destructive">Delete</Button>, "Destructive", "Deletes something. Ask first."],
      ]}
    />
  )
}
