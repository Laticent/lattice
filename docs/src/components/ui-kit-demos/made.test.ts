import { describe, expect, it } from "vitest"
import { place } from "./made"

const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height })
const R = 13
const covers = (p: { x: number; y: number }, b: ReturnType<typeof box>) => p.x + R > b.left && p.x - R < b.right && p.y + R > b.top && p.y - R < b.bottom

describe("the numbered pins on a part's picture", () => {
  it("stands beside its piece, outside it, with its line ending on the piece's edge", () => {
    const piece = box(200, 100, 100, 40)
    const [pin] = place([piece], [piece], 600, 300)
    expect(covers(pin, piece)).toBe(false)
    expect([pin.toX, pin.toY]).toEqual([200, 120])
  })

  it("never covers a word, a control or another pin, though the nearest place would", () => {
    const row = [box(100, 100, 60, 20), box(170, 100, 60, 20), box(240, 100, 60, 20)]
    const label = box(20, 95, 70, 30)
    const pins = place(row, [...row, label], 400, 240)
    for (const p of pins) for (const b of [...row, label]) expect(covers(p, b)).toBe(false)
    for (const [i, p] of pins.entries()) for (const q of pins.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(2 * R)
  })

  it("stays inside a narrow picture", () => {
    const wide = box(10, 100, 340, 40)
    const [pin] = place([wide], [wide], 360, 240)
    expect(pin.x).toBeGreaterThan(R)
    expect(pin.x).toBeLessThan(360 - R)
    expect(covers(pin, wide)).toBe(false)
  })

  it("lines its number up with the one above, off the panel's edge, though it could stand nearer", () => {
    const [title, field] = [box(150, 40, 100, 20), box(156, 120, 100, 20)]
    const [a, b] = place([title, field], [title, field], 360, 240)
    expect(b.x).toBe(a.x)
    const edge = box(120, 0, 1, 240)
    const [off] = place([title], [title], 360, 240, [edge])
    expect(covers(off, edge)).toBe(false)
  })
})
