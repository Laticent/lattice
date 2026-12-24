/**
 * The kit site's theme menu, in every page's header: the kit's own select, over every palette Lattice ships. The choice
 * is `data-palette` on <html>, kept in storage; the head script (tools/build-ui-kit.mjs) sets it before first paint.
 */

import palettes from "kit:palettes"
import { useState } from "react"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"

const KEY = "lx-kit-palette"
const isAccessible = (name: string) => name.startsWith("a11y-")
const plain = (name: string) => {
  const word = name.replace("a11y-", "")
  return word[0].toUpperCase() + word.slice(1)
}

export function PaletteMenu() {
  const root = document.documentElement
  const [value, setValue] = useState(() => (palettes.some((p) => p.name === root.dataset.palette) ? (root.dataset.palette as string) : palettes[0].name))
  const pick = (name: string) => {
    root.dataset.palette = name
    try {
      localStorage.setItem(KEY, name)
    } catch {
      // Storage is off: the choice lasts for this page.
    }
    setValue(name)
  }
  return (
    <Select value={value} onValueChange={pick}>
      <SelectTrigger aria-label="Theme">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {[false, true].map((accessible) => (
          <SelectGroup key={String(accessible)}>
            <SelectLabel>{accessible ? "For Color Blindness" : "Lattice Palettes"}</SelectLabel>
            {palettes
              .filter((p) => isAccessible(p.name) === accessible)
              .map((p) => (
                <SelectItem key={p.name} value={p.name}>
                  <span className="kit-dots" aria-hidden="true">
                    {p.colors.map((c, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of six, in the palette's order
                      <i key={i} style={{ background: c }} />
                    ))}
                  </span>
                  <span className="kit-name">{plain(p.name)}</span>
                </SelectItem>
              ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}
