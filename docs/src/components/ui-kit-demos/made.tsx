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

/** The frame shows a picture: nothing in it may take the page's focus or scroll it. */
export function holdStill() {
  HTMLElement.prototype.focus = () => {}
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

/**
 * One pin per piece: straight out from the middle of a side, as near as it can stand without covering any words or
 * controls (`marks`) or another pin, and with a line that crosses as few of them as it can.
 */
export function place(targets: Box[], marks: Box[], width: number, height: number): Pin[] {
  const pins: Pin[] = []
  for (const t of targets) {
    const midX = (t.left + t.right) / 2
    const midY = (t.top + t.bottom) / 2
    let best: { pin: Pin; cost: number } | undefined
    for (let far = 14 + R; far < Math.max(width, height); far += 6) {
      const spots: Pin[] = [
        { x: t.left - far, y: midY, toX: t.left, toY: midY },
        { x: t.right + far, y: midY, toX: t.right, toY: midY },
        { x: midX, y: t.top - far, toX: midX, toY: t.top },
        { x: midX, y: t.bottom + far, toX: midX, toY: t.bottom },
      ]
      for (const [side, pin] of spots.entries()) {
        const spot = around(pin)
        if (spot.left < 1 || spot.top < 1 || spot.right > width - 1 || spot.bottom > height - 1) continue
        if (marks.some((m) => overlap(spot, m)) || pins.some((p) => overlap(spot, around(p)) || overlap(spot, line(p)))) continue
        const crossed = marks.filter((m) => !holds(t, m) && overlap(line(pin), m)).length + pins.filter((p) => overlap(line(pin), around(p))).length
        const cost = far + crossed * 160 + side
        if (!best || cost < best.cost) best = { pin, cost }
      }
    }
    pins.push(best?.pin ?? { x: Math.max(R + 3, t.left), y: Math.max(R + 3, t.top), toX: t.left, toY: t.top })
  }
  return pins
}

const clear = (c: string) => c === "transparent" || c.endsWith(", 0)") || c.endsWith("/ 0)")
/** Where a piece is: its box, or, for a piece with no box to see (a label, a title), its words, with a little air. */
function boxOf(el: Element): Box {
  const box = el.getBoundingClientRect()
  const look = getComputedStyle(el)
  if (el.matches("svg, input, textarea, hr") || !clear(look.backgroundColor) || look.borderTopWidth !== "0px" || look.borderBottomWidth !== "0px" || !el.textContent) return box
  const words = document.createRange()
  words.selectNodeContents(el)
  const inner = words.getBoundingClientRect()
  return inner.width ? grow(inner, 5) : box
}
/** Every word and control on the picture that a pin must not cover. */
function marksOf(): Box[] {
  const marks: Box[] = []
  const add = (b: Box) => b.right - b.left > 1 && b.bottom - b.top > 1 && !marks.some((m) => same(m, b)) && marks.push(b)
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let n = words.nextNode(); n; n = words.nextNode()) {
    const parent = n.parentElement
    if (!n.textContent?.trim() || !parent || parent.closest(".kit-pins, script, style, noscript, .sr-only") || !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    range.selectNodeContents(n)
    for (const r of range.getClientRects()) add(r)
  }
  for (const el of document.querySelectorAll("button, input, textarea, svg, [role=checkbox], [role=switch]")) if (!el.closest(".kit-pins")) add(el.getBoundingClientRect())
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
        setPins(place(boxes as Box[], marksOf(), innerWidth, innerHeight))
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
