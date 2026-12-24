import { Separator } from "@/components/ui/separator"

export default function SeparatorMeaningDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-4 text-sm">
      <p>Your plan renews on 1 June.</p>
      <Separator decorative={false} />
      <p>Need to stop? Cancel any time before then.</p>
    </div>
  )
}
