import { type TitleRun, TitleRuns } from "@/components/ui/title-runs"

const TITLES: TitleRun[][] = [
  [{ t: "Revenue grew " }, { t: "14%", m: ["mark"] }, { t: " on the quarter" }],
  [{ t: "Why " }, { t: "now", m: ["em"] }, { t: ": the " }, { t: "old", m: ["s"] }, { t: " new plan" }],
  [{ t: "Cost per GB fell to $0.02" }, { t: "1", m: ["sup"] }],
  [{ t: "Ship " }, { t: "lattice render", m: ["code"] }, { t: " in CI" }],
  [{ t: "<script> in a title is just words" }],
]

export default function TitleRunsDemo() {
  return (
    <ol className="flex list-decimal flex-col gap-2 pl-6 text-sm">
      {TITLES.map((runs) => (
        <li key={runs.map((r) => r.t).join("")}>
          <TitleRuns runs={runs} />
        </li>
      ))}
    </ol>
  )
}
