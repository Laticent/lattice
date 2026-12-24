import { Container, type ContainerSize } from "@/components/ui/container"

const SIZES: { size: ContainerSize; width: string }[] = [
  { size: "sm", width: "40rem" },
  { size: "md", width: "48rem" },
  { size: "prose", width: "65ch" },
  { size: "lg", width: "64rem" },
  { size: "xl", width: "80rem" },
  { size: "full", width: "the page" },
]

export default function ContainerSizesDemo() {
  return (
    <div className="w-full overflow-hidden">
      <div className="flex flex-col gap-2" style={{ zoom: 0.25 }}>
        {SIZES.map((s) => (
          <Container key={s.size} size={s.size}>
            <div className="rounded-xl bg-accent-soft px-8 py-6 text-5xl whitespace-nowrap">
              {s.size}: {s.width}
            </div>
          </Container>
        ))}
      </div>
    </div>
  )
}
