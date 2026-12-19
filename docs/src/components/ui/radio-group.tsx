import { cva, type VariantProps } from "class-variance-authority"
import { RadioGroup as RadioGroupPrimitive } from "radix-ui"
import type * as React from "react"

import { cn } from "@/lib/utils"

function RadioGroup({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return (
    <RadioGroupPrimitive.Root
      data-slot="radio-group"
      className={cn("flex items-center", className)}
      {...props}
    />
  )
}

const INSET_RING = "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"

/* `plain` draws only focus and disabled: the caller supplies the look (the default, for the call
 * sites that style their own rows). `chip` is a rounded option that fills with the accent wash when
 * checked. `radio` is the classic circle with a dot; it has no room for a label, so its children
 * become its accessible name (visually hidden). Show the label beside it with a <Label htmlFor>. */
const radioGroupItemVariants = cva(
  [
    "inline-flex items-center justify-center font-semibold transition-colors",
    "outline-none disabled:pointer-events-none disabled:opacity-(--ctl-disabled-opacity)",
  ],
  {
    variants: {
      variant: {
        plain: INSET_RING,
        chip: [
          INSET_RING,
          "rounded-full border border-border px-3 py-1 text-(length:--ctl-font-size-xs) text-muted-foreground",
          "data-[state=checked]:border-(--accent) data-[state=checked]:bg-(--accent-soft) data-[state=checked]:text-(--text-heading)",
        ],
        radio: [
          "size-(--ctl-indicator) shrink-0 rounded-full border border-border bg-background",
          "focus-visible:ring-(length:--ctl-ring-width) focus-visible:ring-(color:--ctl-ring) data-[state=checked]:border-(--accent)",
        ],
      },
    },
    defaultVariants: { variant: "plain" },
  }
)

function RadioGroupItem({
  className,
  variant = "plain",
  children,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Item> &
  VariantProps<typeof radioGroupItemVariants>) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-group-item"
      data-variant={variant}
      className={cn(radioGroupItemVariants({ variant }), className)}
      {...props}
    >
      {variant === "radio" ? (
        <>
          <RadioGroupPrimitive.Indicator className="flex items-center justify-center after:block after:size-(--ctl-indicator-dot) after:rounded-full after:bg-(--accent) after:content-['']" />
          {children ? <span className="sr-only">{children}</span> : null}
        </>
      ) : (
        children
      )}
    </RadioGroupPrimitive.Item>
  )
}

export { RadioGroup, RadioGroupItem, radioGroupItemVariants }
