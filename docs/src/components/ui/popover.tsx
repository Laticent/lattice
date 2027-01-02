import { Popover as PopoverPrimitive } from "radix-ui"
import * as React from "react"

import { focusBoxOverField } from "@/components/ui/focus-return"
import { useEdgePadding } from "@/components/ui/screen-edge"
import { withClaimedFocus } from "@/components/ui/tap-away"
import { cn } from "@/lib/utils"

function Popover({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  container,
  collisionPadding,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content> & {
  /** Where to portal to (default `<body>`). Inside a modal Sheet or Dialog, pass an element INSIDE it: the
   *  modal's scroll lock blocks touch scrolling anywhere outside its own content, so a tall popover in
   *  `<body>` shows but will not scroll on a phone. */
  container?: HTMLElement | null
}) {
  /** What held focus when the panel opened. */
  const before = React.useRef<Element | null>(null)
  /** Its button, which Radix names only while the panel is open. */
  const opener = React.useRef<Element | null>(null)
  const edge = useEdgePadding(collisionPadding)
  return (
    <PopoverPrimitive.Portal container={container ?? undefined}>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        collisionPadding={edge}
        // On a touch screen the panel takes focus, not its first text field, as a dialog's box does: the keyboard rose
        // over the popover it had just opened (owner's iPhone, #4519).
        onOpenAutoFocus={(e) => {
          before.current = document.activeElement
          opener.current = document.querySelector(`[aria-controls="${(e.currentTarget as Element | null)?.id}"]`)
          onOpenAutoFocus?.(e)
          focusBoxOverField(e)
        }}
        // Focus goes back to the trigger only if nothing took it since the panel opened. Radix hands it back when the panel
        // unmounts, after its exit animation, and counts an outside press only once its CLICK ends: a press in the last
        // moments of the fade put focus in a field and lost it again, and the typing went to the trigger
        // (e2e/menu-close-keeps-focus.spec.ts). A dialog's own box is no claim: its focus trap takes focus that was dropped.
        // Focus that sat outside all along is a claim only after a press on it (`withClaimedFocus`), and the press that
        // opened the panel is not one: Compose's code block button sits inside the editor that keeps the focus.
        onCloseAutoFocus={withClaimedFocus((e) => {
          onCloseAutoFocus?.(e)
          const active = document.activeElement
          const box = e.currentTarget as Node | null
          if (!active || active === document.body || active === before.current) return
          if (!box?.contains(active) && !active.matches("[role=dialog],[role=alertdialog]")) e.preventDefault()
        }, opener)}
        className={cn(
          // lx-ui carries the scoped reset (tailwind.css) into the Radix portal,
          // which mounts outside the island root. Keep first.
          "lx-ui",
          // Above the toaster: an open popup outranks a toast (ui/sonner.tsx, LAYERING).
          // No taller than the room beside its button, and it scrolls past that, as the dropdown and the select do: on a phone
          // held sideways the chat's model list was below the screen with no way to reach it. A caller that lays out its own
          // scrolling part passes `overflow-hidden`. A panel that GROWS while open passes `max-h-none overflow-visible`: held to
          // this limit it never measures as too tall, so it stays cut off where it would have flipped to the roomier side.
          "z-(--z-popup) max-h-(--radix-popover-content-available-height) w-72 origin-(--radix-popover-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 lx-menu-motion data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
          className
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
}

function PopoverAnchor({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="popover-header"
      className={cn("flex flex-col gap-1 text-sm", className)}
      {...props}
    />
  )
}

function PopoverTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <div
      data-slot="popover-title"
      className={cn("font-medium", className)}
      {...props}
    />
  )
}

function PopoverDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="popover-description"
      className={cn("text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
}
