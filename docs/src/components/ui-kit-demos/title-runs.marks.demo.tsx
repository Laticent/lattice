import { TitleRuns } from "@/components/ui/title-runs"

const MARKS = ["em", "s", "code", "u", "sup", "sub", "mark"]

export default function TitleRunsMarksDemo() {
  return (
    <ul className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm sm:grid-cols-4">
      {MARKS.map((m) => (
        <li key={m}>
          <TitleRuns runs={[{ t: "Text " }, { t: m, m: [m] }]} />
        </li>
      ))}
      <li>
        <TitleRuns runs={null} fallback="Untitled" />
      </li>
    </ul>
  )
}
