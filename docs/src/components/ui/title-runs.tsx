import * as React from "react"

/** One run of a title: its words and its marks (lib/core/title-runs.mjs). */
export type TitleRun = { readonly t: string; readonly m?: readonly string[] }

// A slide title's styled words, drawn where the Studio lists titles: the slide rail, Present's section rail, the
// motion sheet and the change card (engineering/decisions/2026-12-20-title-text-and-runs.md). Each run is a TEXT NODE
// inside the elements its marks name, from this fixed map and nothing else, so a title's words are never parsed as
// markup: `<script>` in a title draws as the word "<script>" (HARD RULE #22: runs are not a sink). A mark the map does
// not know is ignored. Colors ride the token bridge, so a mark reads in every palette and both modes.
const MARK: Record<string, { tag: "em" | "s" | "code" | "u" | "sup" | "sub" | "mark"; className?: string }> = {
  em: { tag: "em" },
  s: { tag: "s" },
  code: { tag: "code", className: "rounded-sm bg-muted px-0.5 font-mono text-[0.92em]" },
  u: { tag: "u" },
  // Sized and set on the baseline's own line box, so a raised or lowered run never grows a one-line row.
  sup: { tag: "sup", className: "relative top-[-0.4em] align-baseline text-[0.72em] leading-none" },
  sub: { tag: "sub", className: "relative top-[0.25em] align-baseline text-[0.72em] leading-none" },
  mark: { tag: "mark", className: "rounded-sm bg-primary/15 px-0.5 text-inherit" },
}
const ORDER = ["em", "s", "code", "u", "sup", "sub", "mark"]

function wrap(t: string, marks: readonly string[] | undefined): React.ReactNode {
  let node: React.ReactNode = t
  // Innermost last in the order, so `code` inside `em` reads `<em><code>x</code></em>`.
  const ms = (marks ?? []).filter((m) => m in MARK).sort((a, b) => ORDER.indexOf(b) - ORDER.indexOf(a))
  for (const m of ms) {
    const { tag: Tag, className } = MARK[m]
    node = <Tag className={className}>{node}</Tag>
  }
  return node
}

/**
 * A title's runs as styled text, or `fallback` when it has none. The plain text stays the title's identity for
 * everything that is not drawn (an `aria-label`, a lens, a search); pass it to those, not this.
 */
function TitleRuns({
  runs,
  fallback = "",
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & { runs: readonly TitleRun[] | null | undefined; fallback?: string }) {
  return (
    <span data-slot="title-runs" className={className} {...props}>
      {runs?.length
        ? runs.map((r, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: runs are positional and rebuilt whole with the title; two runs may share words
            <React.Fragment key={i}>{wrap(r.t, r.m)}</React.Fragment>
          ))
        : fallback}
    </span>
  )
}

/** Whether a title's runs carry any mark: a surface with nothing to style can keep its plain string. */
const hasMarks = (runs: readonly TitleRun[] | null | undefined): boolean => !!runs?.some((r) => r.m?.length)

export { hasMarks, TitleRuns }
