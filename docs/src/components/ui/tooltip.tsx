import { Tooltip as TooltipPrimitive } from "radix-ui"
import * as React from "react"

import { useEdgePadding } from "@/components/ui/screen-edge"
import { cn } from "@/lib/utils"

// The one hover/focus hint primitive. Replaces native `title=` on icon-only
// controls across the live Studio + site chrome (see engineering/decisions/
// 2026-07-13-native-widget-shadcn-ownership.md). Native `title` is accessible
// but unstyled, color-mode-blind, and touch-blind; Radix Tooltip gives a
// themed surface, a hover/focus delay, and keyboard reachability.
//
// Surface deliberately matches the popover/dropdown language — `bg-popover`,
// `border`, `shadow-md` on the token bridge — so every floating surface reads as
// one system in both color modes (no loud accent fill on a utilitarian hint).
// No arrow: a bordered translucent surface can't render a seamless arrow, and a
// clean floating chip is the more boardroom-restrained choice.

function TooltipProvider({
  delayDuration = 200,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

function Tooltip({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  // Self-provide so a caller can drop in a single <Tooltip> without wiring a
  // root <TooltipProvider>; nesting providers is safe (Radix dedupes context).
  return (
    <TooltipProvider>
      <TooltipPrimitive.Root data-slot="tooltip" {...props} />
    </TooltipProvider>
  )
}

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  sideOffset = 6,
  collisionPadding,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const edge = useEdgePadding(collisionPadding)
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        collisionPadding={edge}
        className={cn(
          // lx-ui carries the scoped reset into the Radix portal (mounted
          // outside the island root). Keep first — same as popover-content.
          "lx-ui",
          "z-(--z-popup) max-w-64 rounded-md border bg-popover px-2 py-1 text-[12px] font-medium text-popover-foreground shadow-md",
          "origin-(--radix-tooltip-content-transform-origin) outline-hidden",
          "data-[side=bottom]:slide-in-from-top-1 data-[side=left]:slide-in-from-right-1 data-[side=right]:slide-in-from-left-1 data-[side=top]:slide-in-from-bottom-1",
          // Radix sets `delayed-open` after the hover delay and `instant-open` when the pointer moves on from another open tip,
          // never `open`. The first tip enters (150 ms); the next one in a run appears at once (motion.md rule 4).
          "lx-tip-motion data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95",
          className
        )}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

// Convenience wrapper for the overwhelmingly common case: a single icon control
// that wants a themed hint in place of a native `title=`. Keeps the migration a
// one-line wrap (`<Tip label="Collapse">{button}</Tip>`) instead of a four-node
// Tooltip tree at every call site. Keep the child's own `aria-label` for the
// accessible NAME — the tooltip is the DESCRIPTION.
//
// THE DESCRIPTION IS STABLE, AND ONLY WHAT THE NAME DOES NOT ALREADY SAY. Radix points
// the trigger's `aria-describedby` at the tooltip only while the tooltip is OPEN, and ours
// opens only on keyboard focus (below). So a screen reader heard the hint on a Mac keyboard
// and not after a VoiceOver swipe on an iPhone, which reached the same button by another
// route: the description depended on how you got there. `Tip` now points the trigger at a
// hidden copy of the hint for as long as it is mounted. And a hint that only repeats the
// name ("Share" on a button named "Share") is no description at all, so it is dropped, and
// one that opens with the name ("Version history — save & restore snapshots") is described
// by the rest. Found on a real iPhone by the owner, PR #3108; e2e/studio-descriptions.spec.ts.
function Tip({
  label,
  ...props
}: {
  label: React.ReactNode
  children: React.ReactNode
  /** Another element that also describes the trigger (a badge's count): kept beside the hint.
   *  Pass it here, not as the child's own `aria-describedby`, which would override the hint's. */
  alsoDescribedBy?: string
  side?: React.ComponentProps<typeof TooltipContent>["side"]
  align?: React.ComponentProps<typeof TooltipContent>["align"]
  sideOffset?: number
  delayDuration?: number
  className?: string
  /** Hold the hint open regardless of hover or focus: for a control whose state needs saying where every
   *  pointer sees it, a touch included (the slide strip's armed delete names what the next tap takes). */
  forceOpen?: boolean
}) {
  if (label == null || label === "") return <>{props.children}</>
  return <KeyboardFocusTip label={label} {...props} />
}

/** The trigger's accessible name as the caller wrote it: the first `aria-label` down a chain of
 *  single `asChild` wrappers (`<DropdownMenuTrigger asChild><button aria-label>`), else the plain
 *  text an element holds (`<button>Save</button>`). Read from props, so it costs a few property
 *  reads per render and no extra render. */
function accessibleNameOf(node: React.ReactNode): string | undefined {
  let el: React.ReactNode = node
  for (let depth = 0; depth < 4 && React.isValidElement(el); depth++) {
    const props = el.props as { "aria-label"?: unknown; children?: React.ReactNode }
    if (typeof props["aria-label"] === "string") return props["aria-label"]
    if (typeof props.children === "string" || typeof props.children === "number") return String(props.children)
    el = props.children
  }
  return undefined
}

/** The hidden container every Tip's description copy lives in (see KeyboardFocusTip). */
function hintHost(): HTMLElement {
  let host = document.getElementById("lx-tip-descriptions")
  if (!host) {
    host = document.createElement("div")
    host.id = "lx-tip-descriptions"
    host.hidden = true
    document.body.append(host)
  }
  return host
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase()

/** What a hint adds to the name: `null` when it only repeats it, the rest when it opens with it and
 *  a separator ("Name — rest", "Name: rest", "Name (K)" keeps its shortcut), else the whole hint. */
export function describedPart(hint: React.ReactNode, name: string | undefined): React.ReactNode | null {
  if (typeof hint !== "string" || !name) return hint
  const h = hint.trim()
  if (squash(h) === squash(name)) return null
  // Only at a word boundary: "Slides overview" on a button named "Slide" says something new.
  const lead = h.toLowerCase().startsWith(name.trim().toLowerCase()) ? h.slice(name.trim().length) : null
  // A hyphen counts only with a space before it: "Re-run" on a button named "Re" is one word.
  if (lead == null || !/^(?:\s|—|–|:|·|\()/.test(lead)) return h
  return lead.replace(/^\s*(?:—|–|:|·|-(?=\s))?\s*/, "") || null
}

function KeyboardFocusTip({
  label,
  children,
  side,
  align,
  sideOffset,
  delayDuration,
  className,
  forceOpen,
  alsoDescribedBy,
}: React.ComponentProps<typeof Tip>) {
  const hintId = React.useId()
  const description = describedPart(label, accessibleNameOf(children))
  // The copy a screen reader reads lives in ONE hidden container at the end of <body>, written by the
  // trigger's ref when it mounts and removed when it unmounts. Not a sibling of the trigger: a hidden
  // element beside it still counts for `:last-child`, so a Tip at the end of a `space-y-*` list would
  // give its button the gap meant for the next item. Not a portal: those cannot render on the server,
  // and switching one on after hydration re-renders every Tip. A hint that is not plain text keeps
  // Radix's own wiring (described while the tooltip is open).
  const describes = typeof description === "string"
  const hintRef = React.useCallback(
    (el: HTMLElement | null) => {
      if (!el || !describes) return
      // The hint rides `aria-label`, not text: a description resolves a referenced element through its
      // `aria-label` (accname, step 2C), and a copy with no text is never found by a text search, so
      // `getByText` in a test (or a page find) does not match a tooltip hint the reader never sees.
      // `role="note"`: ARIA allows `aria-label` on a note but not on a plain span.
      const span = document.createElement("span")
      span.id = hintId
      span.setAttribute("role", "note")
      span.setAttribute("aria-label", description)
      hintHost().append(span)
      return () => span.remove()
    },
    [describes, description, hintId]
  )
  // ON FOCUS, ONLY A KEYBOARD FOCUS. Radix opens a tooltip on any focus that no pointer press just
  // preceded, and that includes focus a surface hands BACK on close: a kept-mounted sheet
  // (ui/persistent-surface.tsx) returns focus to its launcher, and after a tap on a phone the
  // launcher's hint popped up over the toolbar. `:focus-visible` is the browser's own answer to
  // "did this focus come from the keyboard". The open that such a focus asks for is dropped here,
  // in the tooltip's own state, rather than by `preventDefault` on the focus event, which would also
  // switch off the focus handling of any Radix trigger nested in the child (checker review). The
  // test reads the element that took focus, which may be inside a wrapping span. Hover is untouched.
  const [open, setOpen] = React.useState(false)
  const dropOpen = React.useRef(false)
  // A HINT THAT FOCUS OPENED NEVER TAKES A PRESS. Escape that closes a sheet hands focus back to its
  // launcher as a keyboard focus, so the launcher's hint opens and stays until focus moves. On a phone
  // the Chat launcher's hint sat over "Workspace settings" in the header, and the next tap landed on
  // the hint, not the button: one tap eaten. A focus-opened hint is read, never hovered, so it lets the
  // pointer through, and so does Radix's positioning wrapper around it (`lx-tip-passthrough`, the
  // `:has()` rule in styles/tailwind.css). A hint the pointer is on keeps its hit box, which lets the
  // pointer move onto it without closing it (WCAG 1.4.13). That holds when the pointer was ALREADY resting
  // on the trigger as focus arrived (no `pointerenter` fires then), so the focus asks `:hover` too.
  // e2e/model-spine.spec.ts, `mobile` project; tooltip.test.tsx.
  const [viaFocus, setViaFocus] = React.useState(false)
  const onPointerEnter = React.useCallback(() => setViaFocus(false), [])
  // A PRESS CLOSES THE HINT AT ONCE. Radix closes a hint when its trigger is clicked, but a closing hint stays mounted
  // through its fade-out, and while mounted it is still a dismissable layer. Radix gives Escape only to the topmost layer,
  // and a portaled hint outranks a sheet its own trigger opened, so the fading hint took the sheet's first Escape and the
  // sheet stayed open: Version history on the iPad Simulator (sheet-focus-probe.js, second open), and a keyboard user who
  // presses Enter, then Escape, inside the fade. So the close a press asks for skips the fade (`animate-none!`: the `!`
  // beats `animate-out`, which comes later in the sheet at the same specificity; panel.tsx `NO_ENTER` is the open-side
  // twin), Radix's Presence unmounts the hint in the same commit, and the next open fades as usual. A pointer press is
  // marked on its `pointerdown`, the event Radix closes an open hint on (before the click); marked only on the click, the
  // fade had already started, and turning it off mid-way meant its `animationend` never came, so the hint stayed mounted.
  // The capture phase runs before Radix's handler, so the mark and the close land in one commit. The click covers a
  // keyboard press (Enter or Space), which sends no pointerdown. Only a press on an OPEN hint is marked: a hint already
  // fading (Escape or a blur closed it) finishes its fade, because switching the fade off mid-way strands it the same way.
  const [pressed, setPressed] = React.useState(false)
  const openRef = React.useRef(false)
  const onPress = React.useCallback(() => {
    if (openRef.current) setPressed(true)
  }, [])
  const onFocusCapture = React.useCallback((e: React.FocusEvent) => {
    let keyboard = true
    try {
      keyboard = (e.target as Element).matches(":focus-visible")
    } catch {
      // An engine without `:focus-visible` keeps Radix's default.
    }
    if (keyboard) {
      // Only on a device that can hover: a touch screen leaves `:hover` on the last thing tapped, so a
      // phone with a keyboard (tap the launcher, press Escape) would read the finger as a resting pointer.
      let hovered = false
      try {
        hovered = !window.matchMedia("(hover: none)").matches && (e.currentTarget as Element).matches(":hover")
      } catch {
        // No `:hover` or media query to ask: treat the pointer as elsewhere.
      }
      setViaFocus(!hovered)
      return
    }
    // Radix asks to open synchronously, from its own focus handler in this same event.
    dropOpen.current = true
    window.setTimeout(() => {
      dropOpen.current = false
    }, 0)
  }, [])
  const onOpenChange = React.useCallback((next: boolean) => {
    if (next && dropOpen.current) return
    if (next) setPressed(false)
    openRef.current = next
    // NOT reset on close: a closing hint stays on screen through its fade-out, and clearing the flag then
    // gave it its hit box back mid-fade. The tap that moved focus off the launcher went down on Workspace
    // settings and came up on the fading hint, so no click fired (model-spine on `mobile`, 20 of 20). Every
    // open sets the flag again before it matters: a keyboard focus recomputes it, a hover follows a
    // `pointerenter`, and a non-keyboard focus drops the open.
    setOpen(next)
  }, [])
  return (
    <Tooltip delayDuration={delayDuration} open={open || !!forceOpen} onOpenChange={onOpenChange}>
      <TooltipTrigger
        asChild
        ref={hintRef}
        onFocusCapture={onFocusCapture}
        onPointerEnter={onPointerEnter}
        onPointerDownCapture={onPress}
        onClickCapture={onPress}
        {...(describes || alsoDescribedBy || description === null
          ? { "aria-describedby": [describes ? hintId : null, alsoDescribedBy].filter(Boolean).join(" ") || undefined }
          : {})}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side={side} align={align} sideOffset={sideOffset} className={cn(viaFocus && "lx-tip-passthrough pointer-events-none", pressed && "data-[state=closed]:animate-none!", className)}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export { Tip, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }
