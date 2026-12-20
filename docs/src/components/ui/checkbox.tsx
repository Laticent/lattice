import { CheckIcon } from "lucide-react"
import { Checkbox as CheckboxPrimitive } from "radix-ui"
import type * as React from "react"

import { cn } from "@/lib/utils"

// The one checkbox primitive. Replaces native `<input type="checkbox">` in the
// Studio (see engineering/decisions/2026-07-13-native-widget-shadcn-ownership.md).
// Radix supplies the role/aria-checked/keyboard; the box fills with the palette
// accent (`bg-primary` → var(--accent) via the tailwind.css bridge) when checked.
// Same 16px footprint as the native inputs it retires.
function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer size-4 shrink-0 rounded-(--ctl-radius-sm) border border-border bg-background",
        "outline-none focus-visible:ring-(length:--ctl-focus-width) focus-visible:ring-ring focus-visible:ring-offset-[length:var(--ctl-focus-offset)] focus-visible:ring-offset-background",
        "disabled:cursor-not-allowed disabled:opacity-(--ctl-disabled-opacity)",
        "data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="flex items-center justify-center text-current"
      >
        <CheckIcon className="size-3.5" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
