/**
 * The "What it is made of" picture on a lesson: the real part in a frame of its own, held open if it opens, with a
 * numbered pin on each piece. The page's list, beside the frame, says what each number is. lessons.json names the
 * pieces by selector (`made`) and what to press to open the part (`open`).
 */

import { type ComponentType, useEffect, useState } from "react"

type Spec = { open?: string; made: { at: string }[] }
type Pin = { x: number; y: number; toX: number; toY: number }
type Box = { left: number; top: number; right: number; bottom: number }

const R = 13
/** The nearest a pin's middle stands to its piece. */
const NEAR = 12 + R

/** The frame shows a picture: nothing in it may take the page's focus or scroll it. */
export function holdStill() {
  HTMLElement.prototype.focus = () => {}
  // Radix selects the first field's text as it opens; a picture shows the value, not a selection.
  HTMLInputElement.prototype.select = () => {}
  Element.prototype.scrollIntoView = () => {}
}

/** Opens a part as a mouse would. Menus and selects open on the press, everything else on the click. */
export function press(el: HTMLElement) {
  const at = { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }
  el.dispatchEvent(new PointerEvent("pointerdown", at))
  el.dispatchEvent(new PointerEvent("pointerup", at))
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1 }))
}

const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const grow = (b: Box, by: number): Box => ({ left: b.left - by, top: b.top - by, right: b.right + by, bottom: b.bottom + by })
const around = (p: Pin) => grow({ left: p.x, right: p.x, top: p.y, bottom: p.y }, R + 2)
const line = (p: Pin): Box => ({ left: Math.min(p.x, p.toX), right: Math.max(p.x, p.toX), top: Math.min(p.y, p.toY), bottom: Math.max(p.y, p.toY) })
const same = (a: Box, b: Box) => a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom
const holds = (outer: Box, inner: Box) => outer.left <= inner.left && outer.right >= inner.right && outer.top <= inner.top && outer.bottom >= inner.bottom

/** The four ways out of a piece, `far` from its edge: left, right, up and down. */
function spotsOf(t: Box, far: number): Pin[] {
  const midX = (t.left + t.right) / 2
  const midY = (t.top + t.bottom) / 2
  return [
    { x: t.left - far, y: midY, toX: t.left, toY: midY },
    { x: t.right + far, y: midY, toX: t.right, toY: midY },
    { x: midX, y: t.top - far, toX: midX, toY: t.top },
    { x: midX, y: t.bottom + far, toX: midX, toY: t.bottom },
  ]
}
type Around = { marks: Box[]; edges: Box[]; pins: Pin[]; width: number; height: number }
/** Whether a pin can stand there: inside the picture, off every word and control, and clear of the pins before it. A row's
 *  own empty end is a fine place for its number. */
function fits(t: Box, pin: Pin, { marks, pins, width, height }: Around): boolean {
  const spot = around(pin)
  if (!holds({ left: 1, top: 1, right: width - 1, bottom: height - 1 }, spot)) return false
  if (marks.some((m) => overlap(spot, m) && !(holds(m, t) && holds(m, spot)))) return false
  return !pins.some((p) => overlap(spot, around(p)) || overlap(spot, line(p)))
}
const level = (p: Pin) => p.y === p.toY
const inColumn = (a: Pin, b: Pin) => level(b) && a.x === b.x && a.x < a.toX === b.x < b.toX
/** How good a place is, lower is better: near its piece, with a line that crosses nothing, off a panel's edge, in the column. */
function costOf(t: Box, pin: Pin, { marks, edges, pins }: Around): number {
  const far = Math.abs(pin.x - pin.toX) + Math.abs(pin.y - pin.toY)
  const words = marks.filter((m) => !holds(t, m) && overlap(line(pin), m)).length
  const others = pins.filter((p) => overlap(line(pin), around(p)) || overlap(line(pin), line(p))).length
  const onEdge = edges.some((e) => overlap(around(pin), e))
  return far + (words + others) * 160 + (onEdge ? 50 : 0) - (pins.some((p) => inColumn(pin, p)) ? 60 : 0)
}

/**
 * One pin per piece: straight out from the middle of a side, as near as it can stand without covering any words or
 * controls (`marks`) or another pin, off the edge of a box (`edges`) where there is room, and with a line that crosses as
 * few of them as it can. A pin that can line up with an earlier one does, so the numbers read as a column.
 */
export function place(targets: Box[], marks: Box[], width: number, height: number, edges: Box[] = []): Pin[] {
  const pins: Pin[] = []
  const steps = Array.from({ length: Math.ceil(Math.max(width, height) / 6) }, (_, i) => NEAR + i * 6)
  for (const t of targets) {
    const about = { marks, edges, pins, width, height }
    const lined = pins.filter(level).map((p) => (p.x < p.toX ? t.left - p.x : p.x - t.right))
    const open = [...lined.filter((far) => far >= NEAR), ...steps]
      .flatMap((far) => spotsOf(t, far).map((pin, side) => ({ pin, side })))
      .filter(({ pin }) => fits(t, pin, about))
      .map(({ pin, side }) => ({ pin, cost: costOf(t, pin, about) + side }))
    const best = open.reduce((a, b) => (b.cost < a.cost ? b : a), open[0])
    pins.push(best?.pin ?? { x: Math.max(R + 3, t.left), y: Math.max(R + 3, t.top), toX: t.left, toY: t.top })
  }
  return pins
}

const clear = (c: string) => c === "transparent" || c.endsWith(", 0)") || c.endsWith("/ 0)")
function rangeOf(n: Node): Range {
  const range = document.createRange()
  range.selectNodeContents(n)
  return range
}
/** Every line of words you can see in `el`. */
function wordsIn(el: Element): Box[] {
  const lines: Box[] = []
  const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = words.nextNode(); n; n = words.nextNode()) {
    const parent = n.parentElement
    if (!n.textContent?.trim() || !parent || parent.closest(".kit-pins, script, style, noscript, .sr-only") || !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    lines.push(...rangeOf(n).getClientRects())
  }
  return lines
}
/** Where a piece is: its box, or, for a piece with no box to see (a label, a title), its words, with air for the line's dot. */
function boxOf(el: Element): Box {
  const box = el.getBoundingClientRect()
  const look = getComputedStyle(el)
  // A row as wide as the picture leaves no room beside it, so its words are the piece.
  const full = box.left < 2 && box.right > innerWidth - 2
  if (el.matches("svg, input, textarea, hr") || !el.textContent || (!full && (!clear(look.backgroundColor) || look.borderTopWidth !== "0px" || look.borderBottomWidth !== "0px"))) return box
  const lines = full ? wordsIn(el) : [rangeOf(el).getBoundingClientRect()]
  const inner = { left: Math.min(...lines.map((l) => l.left)), top: Math.min(...lines.map((l) => l.top)), right: Math.max(...lines.map((l) => l.right)), bottom: Math.max(...lines.map((l) => l.bottom)) }
  return inner.right > inner.left ? grow(inner, el.querySelector("button, input, a") ? 3 : 7) : box
}
/** The sides of every box a pin must not straddle: a pin stands in a panel or beside it. */
function edgesOf(): Box[] {
  const boxes = [...document.querySelectorAll("[role=dialog], [role=menu], [role=listbox], [data-slot=card], [data-slot=resizable-panel], [data-slot=popover-content], [data-sonner-toast]")].map((el) => el.getBoundingClientRect())
  return boxes.flatMap((b) => [
    { left: b.left, right: b.left + 1, top: b.top, bottom: b.bottom },
    { left: b.right - 1, right: b.right, top: b.top, bottom: b.bottom },
    { left: b.left, right: b.right, top: b.top, bottom: b.top + 1 },
    { left: b.left, right: b.right, top: b.bottom - 1, bottom: b.bottom },
  ])
}
/** Every word and control on the picture that a pin must not cover. */
function marksOf(): Box[] {
  const marks: Box[] = []
  const add = (b: Box) => b.right - b.left > 1 && b.bottom - b.top > 1 && !marks.some((m) => same(m, b)) && marks.push(b)
  wordsIn(document.body).forEach(add)
  for (const el of document.querySelectorAll("button, input, textarea, svg, [role=checkbox], [role=switch]")) if (!el.closest(".kit-pins") && el.checkVisibility({ visibilityProperty: true })) add(el.getBoundingClientRect())
  return marks
}

export function Made({ Demo, spec }: { Demo: ComponentType; spec: Spec }) {
  const [pins, setPins] = useState<Pin[]>([])
  useEffect(() => {
    let live = true
    let last = ""
    let until = performance.now() + 3000
    let pressed = 0
    let frame = 0
    // The part opens, moves and settles on its own time, so the pins follow it until it has stood still.
    const look = () => {
      if (!live) return
      const now = performance.now()
      const found = spec.made.map((m) => document.querySelector(m.at)).map((el) => (el?.getBoundingClientRect().width ? el : null))
      if (spec.open && found.some((f) => !f) && now - pressed > 400) {
        const opener = document.querySelector<HTMLElement>(spec.open)
        if (opener) {
          pressed = now
          press(opener)
        }
      }
      const boxes = found.map((f) => f && boxOf(f))
      const key = boxes.map((b) => b && [b.left, b.top, b.right, b.bottom].map(Math.round).join()).join(";")
      if (key !== last && boxes.every(Boolean)) {
        const behind = document.querySelector("main")
        const modal = document.querySelector("[data-slot$=-overlay]")
        document.documentElement.toggleAttribute("data-alone", !!modal && !found.some((f) => behind?.contains(f)))
        setPins(place(boxes as Box[], marksOf(), innerWidth, innerHeight, edgesOf()))
        document.documentElement.dataset.pinned = String(boxes.length)
      }
      last = key
      frame = now < until ? requestAnimationFrame(look) : 0
    }
    look()
    // A new width moves everything, and closes an open select.
    const again = () => {
      until = performance.now() + 3000
      if (!frame) look()
    }
    addEventListener("resize", again)
    return () => {
      live = false
      removeEventListener("resize", again)
    }
  }, [spec])
  return (
    <>
      <Demo />
      <svg className="kit-pins" aria-hidden="true">
        {pins.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pins are numbered by place
          <g key={i}>
            <line x1={p.x} y1={p.y} x2={p.toX} y2={p.toY} />
            <circle className="dot" cx={p.toX} cy={p.toY} r="3.5" />
            <circle className="pin" cx={p.x} cy={p.y} r={R} />
            <text x={p.x} y={p.y + 5} textAnchor="middle">
              {i + 1}
            </text>
          </g>
        ))}
      </svg>
    </>
  )
}
