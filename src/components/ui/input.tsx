import type * as React from "react"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      // The selection colors only where color-mix() works: legacy Edge (EdgeHTML 15) paints a var() ::selection
      // background onto the element itself (docs/src/styles/native-widgets.css ::selection, and decision 2026-11-12 §6.2).
      className={cn(
        "h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-(--ctl-shadow-xs) transition-[color,box-shadow] outline-none supports-[color:color-mix(in_srgb,red,red)]:selection:bg-primary supports-[color:color-mix(in_srgb,red,red)]:selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-(--ctl-disabled-opacity) md:text-sm dark:bg-input/30",
        "focus-visible:border-ring focus-visible:ring-(length:--ctl-ring-width) focus-visible:ring-(color:--ctl-ring)",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
        className
      )}
      {...props}
    />
  )
}

export { Input }
