import type { ReactNode } from "react"
import { describe, expect, it } from "vitest"
import { toJsx } from "./jsx"

const Button = (_: { size?: string; disabled?: boolean; onClick?: () => void; children?: ReactNode }) => null
const Icon = () => null
const names = { Button, Icon }

describe("the code under a playground", () => {
  it("is what a person would write: a true value bare, a false or missing one left out", () => {
    expect(toJsx(<Button size="sm" disabled>Save</Button>, names)).toBe('<Button size="sm" disabled>Save</Button>')
    expect(toJsx(<Button size={undefined} disabled={false}>Save</Button>, names)).toBe("<Button>Save</Button>")
  })

  it("puts more than one child on lines of their own, and closes an empty one", () => {
    expect(toJsx(<Button><Icon />Save</Button>, names)).toBe("<Button>\n  <Icon />\n  Save\n</Button>")
  })

  it("refuses a component it has no name for, since a minified build has lost it", () => {
    expect(() => toJsx(<Icon />, { Button })).toThrow(/name every component/)
  })
})
