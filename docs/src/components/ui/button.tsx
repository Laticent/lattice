import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"
import type * as React from "react"

import { cn } from "@/lib/utils"

// Sizes are Tailwind spacing steps, and Tailwind's spacing unit IS the layer's (`--spacing: var(--ctl-space)` in
// tailwind.css), so `h-8` is the layer's `--ctl-h-sm`; the pixel-parity spec pins the two together. The ring,
// shadow, opacity and derived colors have no layer-backed Tailwind name, so they read their tokens directly
// (lib/ui/controls.tokens.css); a literal for any of them fails `checkControlLayer`. The player twin of this component is `.lx-ctl` in lib/ui/controls.css.
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,opacity] outline-none focus-visible:border-ring focus-visible:ring-(length:--ctl-ring-width) focus-visible:ring-(color:--ctl-ring) disabled:pointer-events-none disabled:opacity-(--ctl-disabled-opacity) aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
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
        default: "h-9 px-4 has-[>svg]:px-3",
        xs: "h-6 gap-1 rounded-md px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5",
        lg: "h-10 rounded-md px-6 has-[>svg]:px-4",
        icon: "size-9",
        "icon-xs": "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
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
