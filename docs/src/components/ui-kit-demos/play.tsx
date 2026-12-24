/**
 * A lesson's playground on the kit site: the part itself, a few choices beside it, and the code for what is on the stage.
 * A `<name>.play.tsx` file describes one (`PlaySpec`); mount.tsx renders it into the three places its page keeps for it.
 */

import { type ReactNode, useState } from "react"
import { createPortal } from "react-dom"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { type Modules, toCode } from "./jsx"

export type PlaySpec = {
  /** The choices, in order: a name, then each value with its plain word. The first value is the start. */
  knobs: { id: string; label: string; options: [value: string, label: string][] }[]
  /** Every component `render` uses, by the module it comes from: the code names and imports them from this. */
  from: Modules
  render: (value: Record<string, string>) => ReactNode
  /** How much larger than life the part stands. */
  zoom?: number
}

/** The few token kinds a playground's code has, in the colors the site's other code uses (site.css, `.shiki`). */
const KINDS: [RegExp, string][] = [
  [/^"/, "var(--sk-token-string)"],
  [/^(import|from)$/, "var(--sk-token-keyword)"],
  [/^<|>$/, "var(--sk-token-punctuation)"],
]
function Tokens({ code }: { code: string }) {
  return code.split(/("[^"]*"|<\/?[A-Z]\w*|\/?>|\b(?:import|from)\b)/g).map((text, i) => {
    const color = KINDS.find(([test]) => test.test(text))?.[1]
    // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one string, in order
    return color ? <span key={i} style={{ color }}>{text}</span> : text
  })
}

export function Play({ spec, controls, code }: { spec: PlaySpec; controls: Element; code: Element }) {
  const [value, setValue] = useState(() => Object.fromEntries(spec.knobs.map((k) => [k.id, k.options[0][0]])))
  const shown = spec.render(value)
  return (
    <>
      <div className="grid place-items-center" style={{ zoom: spec.zoom ?? 1 }}>
        {shown}
      </div>
      {createPortal(
        spec.knobs.map((k) => (
          <div key={k.id} className="grid gap-2">
            <span className="text-sm font-semibold text-heading">{k.label}</span>
            <RadioGroup value={value[k.id]} onValueChange={(v) => setValue((o) => ({ ...o, [k.id]: v }))} aria-label={k.label} className="flex flex-wrap gap-1.5">
              {k.options.map(([v, label]) => (
                <RadioGroupItem key={v} variant="chip" value={v}>
                  {label}
                </RadioGroupItem>
              ))}
            </RadioGroup>
          </div>
        )),
        controls
      )}
      {createPortal(<Tokens code={toCode(shown, spec.from)} />, code)}
    </>
  )
}
