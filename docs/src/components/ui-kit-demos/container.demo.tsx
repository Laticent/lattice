import { useState } from "react"
import { Container, type ContainerSize } from "@/components/ui/container"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

const SIZES: ContainerSize[] = ["sm", "md", "prose", "full"]

export default function ContainerDemo() {
  const [size, setSize] = useState<ContainerSize>("prose")
  return (
    <div className="flex w-full flex-col items-center gap-4">
      <ToggleGroup type="single" variant="segment" value={size} onValueChange={(v) => v && setSize(v as ContainerSize)} aria-label="Size">
        {SIZES.map((s) => (
          <ToggleGroupItem variant="segment" key={s} value={s}>
            {s}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="w-full rounded-md border border-dashed">
        <Container size={size} className="rounded-md bg-accent-soft py-4 text-sm">
          size="{size}": the content column, centered with gutters. A reading column of prose stops near 65 characters
          a line, however wide the window.
        </Container>
      </div>
    </div>
  )
}
