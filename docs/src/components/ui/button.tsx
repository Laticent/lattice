import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"
import type * as React from "react"

import { cn } from "@/lib/utils"

// Every size, ring, shadow and derived color here is a token from the shared control layer
// (lib/ui/controls.tokens.css), which the exported player reads too; a literal for one of them fails
// `checkControlLayer`. The player twin of this component is `.lx-ctl` in lib/ui/controls.css.
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-(--ctl-gap) rounded-md text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-(length:--ctl-ring-width) focus-visible:ring-(color:--ctl-ring) disabled:pointer-events-none disabled:opacity-(--ctl-disabled-opacity) aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-(--ctl-icon)",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-(--ctl-fill-hover)",
        destructive:
          "bg-destructive-mark text-destructive-foreground hover:bg-destructive-mark/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40",
        outline:
          "border bg-background shadow-(--ctl-shadow-xs) hover:bg-accent hover:text-accent-foreground dark:border-input dark:bg-(--ctl-wash) dark:hover:bg-(--ctl-wash-hover)",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-(--ctl-surface-alt-hover)",
        ghost:
          "hover:bg-accent hover:text-accent-foreground dark:hover:bg-(--ctl-hover-dim)",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-(--ctl-h) px-(--ctl-pad-x) has-[>svg]:px-(--ctl-pad-x-icon)",
        xs: "h-(--ctl-h-xs) gap-(--ctl-gap-xs) rounded-md px-(--ctl-pad-x-xs) text-xs has-[>svg]:px-(--ctl-pad-x-icon-xs) [&_svg:not([class*='size-'])]:size-(--ctl-icon-xs)",
        sm: "h-(--ctl-h-sm) gap-(--ctl-gap-sm) rounded-md px-(--ctl-pad-x-sm) has-[>svg]:px-(--ctl-pad-x-icon-sm)",
        lg: "h-(--ctl-h-lg) rounded-md px-(--ctl-pad-x-lg) has-[>svg]:px-(--ctl-pad-x-icon-lg)",
        icon: "size-(--ctl-h)",
        "icon-xs": "size-(--ctl-h-xs) rounded-md [&_svg:not([class*='size-'])]:size-(--ctl-icon-xs)",
        "icon-sm": "size-(--ctl-h-sm)",
        "icon-lg": "size-(--ctl-h-lg)",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
