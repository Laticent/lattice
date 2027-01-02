import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react"
import { Select as SelectPrimitive } from "radix-ui"
import * as React from "react"

import { sideInsets, useEdgePadding } from "@/components/ui/screen-edge"
import { TapAway, useOpenState } from "@/components/ui/tap-away"
import { cn } from "@/lib/utils"

function Select({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Root>) {
  // A select is always modal, so it always draws the tap-away layer while open (tap-away.tsx).
  const [isOpen, setOpen] = useOpenState(open, defaultOpen, onOpenChange)
  return (
    <>
      <SelectPrimitive.Root data-slot="select" open={isOpen} onOpenChange={setOpen} {...props} />
      {isOpen && <TapAway onTap={() => setOpen(false)} />}
    </>
  )
}

function SelectGroup({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Group>) {
  return <SelectPrimitive.Group data-slot="select-group" {...props} />
}

function SelectValue({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Value>) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger> & {
  size?: "sm" | "default"
}) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "flex w-fit items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 py-2 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-[placeholder]:text-muted-foreground data-[size=default]:h-9 data-[size=sm]:h-8 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon className="size-4 opacity-50" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

/** Radix's own screen margin for an item-aligned list (CONTENT_MARGIN in @radix-ui/react-select). */
const SCREEN_MARGIN = 10

/**
 * Keep an item-aligned list inside the screen.
 *
 * WHY. In item-aligned mode Radix places the list so the chosen row sits over the trigger, and
 * clamps that placement against the TRIGGER's width, not the list's. A list whose longest row is
 * wider than the trigger (`Auto — Component's own` in a 176px phone trigger) therefore ran past
 * the right edge of a 393px screen. Measured in WebKit at phone width: six Settings pickers ended
 * at 394–395px. This slides the list's positioned wrapper left by the overflow, never past the
 * left margin, and caps the width at the screen, after every placement Radix writes. The margin is
 * the camera strip where that is wider (screen-edge.ts), and a list that starts in it moves right. It takes
 * the node rather than a ref because Radix mounts the list a render after the Content element.
 */
function useInScreen(content: HTMLDivElement | null, itemAligned: boolean) {
  React.useLayoutEffect(() => {
    const wrapper = content?.parentElement
    if (!itemAligned || !content || !wrapper) return
    const clamp = () => {
      const inset = sideInsets()
      const from = Math.max(SCREEN_MARGIN, inset.left)
      const to = window.innerWidth - Math.max(SCREEN_MARGIN, inset.right)
      const max = to - from
      content.style.maxWidth = `${max}px`
      const r = wrapper.getBoundingClientRect()
      const over = r.right - to
      if (over > 0.5) wrapper.style.left = `${Math.max(from, r.left - over)}px`
      else if (from - r.left > 0.5) wrapper.style.left = `${from}px`
    }
    clamp()
    // Radix writes `left` again when the selected row mounts or the window resizes; follow it.
    const watch = new MutationObserver(clamp)
    watch.observe(wrapper, { attributes: true, attributeFilter: ["style"] })
    return () => watch.disconnect()
  }, [content, itemAligned])
}

function SelectContent({
  className,
  children,
  position = "item-aligned",
  align = "center",
  // Radix's own default for a select that opens beside its button; named here so the camera strip can raise it.
  collisionPadding = SCREEN_MARGIN,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Content>) {
  const [node, setNode] = React.useState<HTMLDivElement | null>(null)
  useInScreen(node, position === "item-aligned")
  const edge = useEdgePadding(collisionPadding)
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        ref={setNode}
        data-slot="select-content"
        className={cn(
          // Above the toaster: an open popup outranks a toast (ui/sonner.tsx, LAYERING). Radix copies this z-index
          // onto the positioned wrapper. Pinned by e2e/popup-above-toast.spec.ts.
          "relative box-border z-(--z-popup) max-h-(--radix-select-content-available-height) min-w-[8rem] origin-(--radix-select-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border bg-popover text-popover-foreground shadow-md data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 lx-menu-motion data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
          position === "popper" &&
            "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
          className
        )}
        position={position}
        collisionPadding={edge}
        align={align}
        {...props}
      >
        <SelectScrollUpButton />
        <SelectPrimitive.Viewport
          className={cn(
            "p-1",
            position === "popper" &&
              "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)] scroll-my-1"
          )}
        >
          {children}
        </SelectPrimitive.Viewport>
        <SelectScrollDownButton />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Label>) {
  return (
    <SelectPrimitive.Label
      data-slot="select-label"
      className={cn("px-2 py-1.5 text-xs text-muted-foreground", className)}
      {...props}
    />
  )
}

function SelectItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
        className
      )}
      {...props}
    >
      <span
        data-slot="select-item-indicator"
        className="absolute right-2 flex size-3.5 items-center justify-center"
      >
        <SelectPrimitive.ItemIndicator>
          <CheckIcon className="size-4" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      // No margin: the same 9px box and full-width line as dropdown-menu's separator (its viewport's p-1 is the menu pad).
      className={cn("pointer-events-none lx-menu-separator", className)}
      {...props}
    />
  )
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
  return (
    <SelectPrimitive.ScrollUpButton
      data-slot="select-scroll-up-button"
      className={cn(
        // OVER the list, not in its flow (both arrows). Radix lays an item-aligned list out from its bottom edge and mounts an
        // arrow only while the list can scroll that way, so an arrow in the flow moved every row 24px the frame after a scroll
        // reached the end: under a pointer already on its way to a row (flaky shape F10, e2e/select-in-screen.spec.ts).
        "absolute inset-x-0 top-0 z-10 flex cursor-default items-center justify-center bg-popover py-1",
        className
      )}
      {...props}
    >
      <ChevronUpIcon className="size-4" />
    </SelectPrimitive.ScrollUpButton>
  )
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
  return (
    <SelectPrimitive.ScrollDownButton
      data-slot="select-scroll-down-button"
      className={cn(
        "absolute inset-x-0 bottom-0 z-10 flex cursor-default items-center justify-center bg-popover py-1",
        className
      )}
      {...props}
    >
      <ChevronDownIcon className="size-4" />
    </SelectPrimitive.ScrollDownButton>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
