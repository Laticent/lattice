import { Kbd, KbdGroup } from "@/components/ui/kbd"

export default function KbdDemo() {
  return (
    <ul className="flex flex-col gap-3 text-sm">
      <li className="flex items-center justify-between gap-8">
        Command palette
        <KbdGroup>
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </li>
      <li className="flex items-center justify-between gap-8">
        Next slide
        <Kbd>Space</Kbd>
      </li>
      <li className="flex items-center justify-between gap-8">
        Close
        <Kbd>Esc</Kbd>
      </li>
    </ul>
  )
}
