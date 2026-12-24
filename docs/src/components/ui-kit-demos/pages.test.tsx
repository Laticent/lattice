import { cleanup, render, waitFor } from "@testing-library/react"
import * as icons from "lucide-react"
import type { ComponentType } from "react"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { toCode } from "./jsx"
import lessons from "./lessons.json"
import { press } from "./made"
import type { PlaySpec } from "./play"

// What the kit site's lessons say, against the live parts themselves: a playground's code imports all it uses, and every
// numbered piece in lessons.json is really there to point at.

const plays = import.meta.glob<{ default: PlaySpec }>("./*.play.tsx", { eager: true })
const demos = import.meta.glob<{ default: ComponentType }>("./*.demo.tsx", { eager: true })
const pictures = import.meta.glob<{ default: ComponentType }>("./*.made.tsx", { eager: true })
type Lesson = { open?: string; made?: { at: string }[] }

afterEach(cleanup)

/** Every combination of a playground's choices. */
const picks = (spec: PlaySpec) => spec.knobs.reduce<Record<string, string>[]>((all, k) => all.flatMap((v) => k.options.map(([o]) => ({ ...v, [k.id]: o }))), [{}])

const kit = import.meta.glob<Record<string, unknown>>(["../ui/*.tsx", "!../ui/*.test.tsx"], { eager: true })

describe("a playground's code", () => {
  it.each(Object.entries(plays))("%s takes each name from the module that exports it", (_, { default: spec }) => {
    for (const [module, names] of Object.entries(spec.from)) {
      const real: Record<string, unknown> = module === "lucide-react" ? icons : kit[module.replace("@/components/ui/", "../ui/").concat(".tsx")]
      for (const [name, component] of Object.entries(names)) expect(real[name] === component, `${name} from ${module}`).toBe(true)
    }
  })

  it.each(Object.entries(plays))("%s imports each component it names, and nothing it does not, for every choice", (_, { default: spec }) => {
    for (const value of picks(spec)) {
      const code = toCode(spec.render(value), spec.from)
      const imported = [...code.matchAll(/^import \{ ([^}]+) \} from/gm)].flatMap((m) => m[1].split(", ")).sort()
      const named = [...new Set([...code.matchAll(/<([A-Z]\w*)/g)].map((m) => m[1]))].sort()
      expect(imported).toEqual(named)
    }
  })
})

describe("a lesson's numbered pieces", () => {
  // jsdom has no PointerEvent, no pointer capture and no scrolling; Radix asks for all three as a menu opens.
  beforeAll(() => {
    class Pointer extends MouseEvent {
      pointerType: string
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init)
        this.pointerType = init.pointerType ?? ""
      }
    }
    vi.stubGlobal("PointerEvent", Pointer)
    Element.prototype.hasPointerCapture ??= () => false
    Element.prototype.scrollIntoView ??= () => {}
  })
  afterAll(() => vi.unstubAllGlobals())

  const taught = Object.entries(lessons as Record<string, Lesson>).filter(([, l]) => l.made)
  it.each(taught)("%s: each is on the live part", async (name, { open, made }) => {
    const Demo = (pictures[`./${name}.made.tsx`] ?? demos[`./${name}.demo.tsx`]).default
    render(<Demo />)
    if (open) press(document.querySelector<HTMLElement>(open) as HTMLElement)
    await waitFor(() => expect((made ?? []).map((m) => m.at).filter((at) => !document.querySelector(at))).toEqual([]))
  })
})
