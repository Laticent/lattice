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
        segment: "px-3 py-1 text-(length:--ctl-font-size-xs) data-[state=on]:bg-primary data-[state=on]:text-primary-foreground",
        chip: [
          "rounded-full border border-border px-3 py-1 text-(length:--ctl-font-size-xs) text-muted-foreground",
          "data-[state=on]:border-(--accent) data-[state=on]:bg-(--accent-soft) data-[state=on]:text-(--text-heading)",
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
