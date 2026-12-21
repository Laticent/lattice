import { cva, type VariantProps } from "class-variance-authority"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"
import type * as React from "react"

import { cn } from "@/lib/utils"

/* `plain` draws only focus and disabled: the caller supplies the look (the default, for the call
 * sites that style their own items). `segment` is a framed row of options, the pressed one filled
 * with the accent; give the group and its items the same variant. `chip` is a rounded option that
 * fills with the accent wash when on. */
const toggleGroupVariants = cva("flex items-center", {
  variants: {
    variant: {
      plain: "",
      segment: "overflow-hidden rounded-md border border-border",
      chip: "flex-wrap gap-1.5",
    },
  },
  defaultVariants: { variant: "plain" },
})

/* SIZE, for the kit's own looks (segment, chip; `plain` adds nothing, its caller sizes it: about 46 Studio items do).
 * An item states its own line height (the Studio's 1.6), so it is as tall in an app with Preflight's 1.5 or with
 * the browser's `normal` as it is in the Studio: inbox round 1's outside app measured 24px against the Studio's 20px.
 * A variant that sets a font size repeats it after the size: tailwind-merge drops a `leading-*` that precedes one.
 * On a coarse pointer it is at least 44px tall, the touch target SKILL.md's Phones section asks for (it was 26px on
 * WebKit's iPhone, inbox round 1). */
const toggleGroupItemVariants = cva(
  [
    "inline-flex items-center justify-center font-medium transition-colors",
    "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    "disabled:pointer-events-none disabled:opacity-(--ctl-disabled-opacity)",
  ],
  {
    variants: {
      variant: {
        plain: "",
        segment: "px-3 py-1 text-(length:--ctl-font-size-xs) leading-[1.6] pointer-coarse:min-h-11 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground",
        chip: [
          "rounded-full border border-border px-3 py-1 text-(length:--ctl-font-size-xs) leading-[1.6] text-muted-foreground pointer-coarse:min-h-11",
          "data-[state=on]:border-(--accent) data-[state=on]:bg-accent-soft data-[state=on]:text-heading",
        ],
      },
    },
    defaultVariants: { variant: "plain" },
  }
)

function ToggleGroup({
  className,
  variant = "plain",
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root> &
  VariantProps<typeof toggleGroupVariants>) {
  return (
    <ToggleGroupPrimitive.Root
      data-slot="toggle-group"
      data-variant={variant}
      className={cn(toggleGroupVariants({ variant }), className)}
      {...props}
    />
  )
}

function ToggleGroupItem({
  className,
  variant = "plain",
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item> &
  VariantProps<typeof toggleGroupItemVariants>) {
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      data-variant={variant}
      className={cn(toggleGroupItemVariants({ variant }), className)}
      {...props}
    />
  )
}

export { ToggleGroup, ToggleGroupItem, toggleGroupItemVariants, toggleGroupVariants }
