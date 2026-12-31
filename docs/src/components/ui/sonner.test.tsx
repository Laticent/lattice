import { act, cleanup, render, waitFor } from "@testing-library/react"
import { toast } from "sonner"
import { afterEach, describe, expect, it } from "vitest"
import { Toaster } from "./sonner"

const region = () => document.querySelector("[data-react-aria-top-layer]") as HTMLElement

describe("the notices' region", () => {
  afterEach(() => {
    toast.dismiss()
    cleanup()
  })

  it("holds something before the first notice, and after the last: VoiceOver on an iPhone misses a notice put into an empty one", async () => {
    render(<Toaster />)
    expect(region().getAttribute("aria-live")).toBe("polite")
    expect(region().childElementCount).toBe(1)
    expect(region().textContent).toBe("")
    act(() => void toast("Words discarded", { action: { label: "Undo", onClick: () => {} } }))
    await waitFor(() => expect(region().querySelector("[data-sonner-toast] button")?.textContent).toBe("Undo"))
    act(() => void toast.dismiss())
    await waitFor(() => expect(region().querySelector("[data-sonner-toast]")).toBeNull(), { timeout: 3000 })
    expect(region().childElementCount).toBeGreaterThan(0)
  })

  it("holds it too when a notice was there first", async () => {
    toast("Storage is full", { duration: Number.POSITIVE_INFINITY })
    render(<Toaster />)
    await waitFor(() => expect(region().querySelector("[data-sonner-toast]")).not.toBeNull())
    act(() => void toast.dismiss())
    await waitFor(() => expect(region().querySelector("[data-sonner-toast]")).toBeNull(), { timeout: 3000 })
    expect(region().childElementCount).toBeGreaterThan(0)
  })
})
