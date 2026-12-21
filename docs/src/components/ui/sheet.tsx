import { XIcon } from "lucide-react"
import { Dialog as SheetPrimitive } from "radix-ui"
import * as React from "react"
import { useFocusHandBack } from "@/components/ui/focus-return"
import { useKeyboardInset } from "@/components/ui/keyboard-inset"
import { usePagePin } from "@/components/ui/page-pin"
import { usePersistentIds } from "@/components/ui/persistent-surface"
import { useSwipeDismiss } from "@/components/ui/swipe-dismiss-hook"
import { cn } from "@/lib/utils"

function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  return (
    <SheetPrimitive.Overlay
      data-slot="sheet-overlay"
      className={cn(
        // `lx-scrim` (tailwind.css): fades on a transition and leaves AFTER the sheet (400 ms over 300), for the reason
        // `DialogOverlay` gives (ui/dialog.tsx): an overlay that finished first was mounted again after a sheet still
        // sliding out, on top of it.
        "lx-scrim fixed inset-0 z-50 bg-black/50",
        className
      )}
      {...props}
    />
  )
}

/** THE PHONE DRAWER'S BOX, shared by the kit's bottom sheet and every phone panel (ui/panel.tsx), so the two cannot drift:
 *  full width on the bottom edge, rounded top corners, and standing on the software keyboard while a field in it has
 *  focus. `[data-typing-held]` counts as focus through the tap that ends the typing (ui/panel.tsx `useSheetTapHold`).
 *  Written out, not composed: inside a variant the class must be a literal for Tailwind's scan. */
export const PHONE_DRAWER =
  "inset-x-0 bottom-0 [&:has(input:focus,textarea:focus,select:focus,[data-typing-held])]:bottom-[var(--kb)] rounded-t-2xl border-t"

/** A phone drawer makes room under the toasts (`--toast-reach`, ui/toast-reach.ts) and the home indicator; while a field
 *  has focus the drawer already stands on the keyboard, and so does the toast, so the keyboard comes off the reach
 *  (ui/panel.tsx TOAST_ROOM explains both). */
export const TOAST_ROOM_MOBILE =
  "pb-[max(env(safe-area-inset-bottom),var(--toast-reach))] [&:has(input:focus,textarea:focus,select:focus,[data-typing-held])]:pb-[max(env(safe-area-inset-bottom),calc(var(--toast-reach)-var(--kb)))]"

/** The box a sheet draws on each side — shared with `PanelSheet`'s persistent variant.
 *  `lx-sheet` transitions only `translate` and `opacity` (engineering/motion.md §4 rule 7). A transition over
 *  `transition-property`'s initial value, `all`, animated every layout change on an open sheet for 500 ms: a phone
 *  sheet's lift onto the keyboard (`bottom`, `height`), and the room a sheet makes under a toast (`padding-bottom`,
 *  ui/panel.tsx TOAST_ROOM), which left Share's Download button under the toast for the first
 *  frames (share-export-step-bound.spec.ts). Those land at once.
 *  Each side also makes room under a bottom toast (`--toast-reach`, ui/toast-reach.ts; ui/panel.tsx TOAST_ROOM): a
 *  right-hand sheet stands under the bottom-right toast at every width, and on a phone (600 px or less, Sonner's phone
 *  layout) the toast spans the width, so a left-hand sheet does too. A bottom sheet's room is the phone panel's own
 *  (ui/panel.tsx `TOAST_ROOM_MOBILE`, with the keyboard). */
export function sheetBox(side: "top" | "right" | "bottom" | "left") {
  return cn(
    // `lx-sheet` + `lx-sheet-<side>` (tailwind.css): a transition, not keyframes, so a sheet reversed mid-slide turns
    // around from where it is (engineering/motion.md rule 8); it enters from @starting-style, holds through its exit for
    // Radix, fades instead of sliding with reduced motion, and stops while a finger drags it (ui/swipe-dismiss.ts).
    "lx-sheet fixed z-50 flex flex-col gap-4 bg-background shadow-lg",
    `lx-sheet-${side}`,
    side === "right" && "inset-y-0 right-0 h-full w-3/4 border-l pb-[var(--toast-reach)] sm:max-w-sm",
    side === "left" && "inset-y-0 left-0 h-full w-3/4 border-r max-[600px]:pb-[var(--toast-reach)] sm:max-w-sm",
    side === "top" && "inset-x-0 top-0 h-auto border-b",
    // A BOTTOM SHEET IS THE STUDIO'S PHONE DRAWER (owner, #4421: "why does the drawer not look like and behave like what we
    // have in Lattice?"). It is built from the same two definitions as every phone panel, below, proven on a real iPhone
    // (the owner's "ok 28"): rounded top corners, full width on the bottom edge, and while a field in it has focus it
    // stands on the software keyboard (`bottom: var(--kb)`, published by `useKeyboardInset` while it is open; iOS does not
    // move the layout viewport for the keyboard, so `bottom: 0` is under it). Keyed off focus, as the panels are: a sheet
    // with no field focused has no reason to move (an unconditional lift halved the Share sheet on an iPhone, PR #2555).
    // On top of the panel's box, the kit's drawer is as tall as its content, up to the screen less a 54px band of the page
    // (`3.375rem`, the app header) or the visible height while typing, and scrolls inside past that; its last row keeps
    // 16px from the bottom edge or the keyboard (more if the home indicator or a toast needs it). A panel's own height,
    // padding and overflow come after these and replace them (tailwind-merge), so no panel changes. A short form belongs in
    // a `dialog`, which floats as a centered card (ui/dialog.tsx DIALOG_BOX).
    side === "bottom" &&
      cn(
        PHONE_DRAWER,
        TOAST_ROOM_MOBILE,
        "h-auto max-h-[calc(100dvh-3.375rem)] overflow-y-auto [&:has(input:focus,textarea:focus,select:focus,[data-typing-held])]:max-h-(--vvh) pb-[max(env(safe-area-inset-bottom),var(--toast-reach),1rem)] [&:has(input:focus,textarea:focus,select:focus,[data-typing-held])]:pb-[max(env(safe-area-inset-bottom),calc(var(--toast-reach)-var(--kb)),1rem)]"
      )
  )
}

/**
 * HOLDS A PHONE SHEET STILL THROUGH THE TAP THAT ENDS THE TYPING.
 *
 * Three rules on a phone change the layout while a text field has focus: `MOBILE_HEIGHT` makes
 * the sheet 54px taller, `MOBILE_BASE` lifts it by `--kb`, and `PINNED_FIELD_ROW` (ui/panel.tsx) takes the
 * typed-in settings row out of flow and pins it above the keyboard. A tap on a control blurs the
 * field at `mousedown`, all three undo at once, and the `click` that follows lands on whatever
 * moved under the finger (followup 2547-p2). Measured in WebKit on the iPhone 15 Pro profile and
 * in Chromium at 390px with touch: in the phone Library, typing a search and tapping the Design
 * tab selected nothing (the sheet shrank and the tab slid 54px down); in Deck settings, typing a
 * deck name and tapping Language hit the help line above it (the pinned row dropped back into
 * the list and Language slid 94px down).
 *
 * The Live panel and the command palette fixed their own buttons by keeping focus in the field
 * (`onMouseDown` preventDefault). That is wrong as a rule for every sheet: the field never blurs
 * before the click, so a field that saves on blur (Deck name, the Workspace sheet's spending cap)
 * has not saved when the button's handler runs. So this keeps the blur and holds the LAYOUT: from
 * the press until its click has landed, the field that had focus carries `data-typing-held`, and
 * all three rules count `[data-typing-held]` as focus. It lets go on the next task after the
 * click, at once on `pointercancel` (the press became a scroll), and `HOLD_AFTER_UP_MS` after a
 * release that brings no click.
 *
 * A press on another field is left alone: focus moves field to field and the layout stays.
 *
 * On a real iPhone the keyboard also closes on that blur and iOS moves the visual viewport
 * itself; whether its hit test runs before that move is UNVERIFIED (no iOS device here).
 */
const HOLD_AFTER_UP_MS = 500;
const HOLD_MAX_MS = 5000;
export function useSheetTapHold(active: boolean): void {
	React.useEffect(() => {
		if (!active || typeof document === 'undefined') return;
		let held: Element | null = null;
		let timer = 0;
		const release = () => {
			window.clearTimeout(timer);
			held?.removeAttribute('data-typing-held');
			held = null;
		};
		const later = (ms: number) => {
			window.clearTimeout(timer);
			timer = window.setTimeout(release, ms);
		};
		const onDown = (e: PointerEvent) => {
			const target = e.target instanceof Element ? e.target : null;
			const sheet = target?.closest('[role="dialog"]');
			const field = document.activeElement;
			if (!target || !sheet || !field || target.closest('input,textarea,select')) return;
			if (!field.matches('input,textarea,select') || !sheet.contains(field)) return;
			release();
			held = field;
			field.setAttribute('data-typing-held', '');
			later(HOLD_MAX_MS);
		};
		const onUp = () => {
			if (held) later(HOLD_AFTER_UP_MS);
		};
		const onClick = () => {
			if (held) later(0);
		};
		document.addEventListener('pointerdown', onDown, true);
		document.addEventListener('pointerup', onUp, true);
		document.addEventListener('pointercancel', release, true);
		document.addEventListener('click', onClick, true);
		return () => {
			document.removeEventListener('pointerdown', onDown, true);
			document.removeEventListener('pointerup', onUp, true);
			document.removeEventListener('pointercancel', release, true);
			document.removeEventListener('click', onClick, true);
			release();
		};
	}, [active]);
}


/**
 * WHICH POINTERS ARE DOWN ON A SCRIM, kept outside any one sheet: the scrim a finger touched can be replaced by the next
 * sheet's before the finger lifts (see `SheetContent`). A tap is exactly one pointer, down and up on a scrim, that did not
 * move past `TAP_SLOP` (read from its pointermoves) and was not held past `TAP_MAX_MS`. A second finger spoils it, a pointercancel (a scroll) ends it,
 * and every entry carries its event time, so a stale entry (a finger that lifted somewhere else) never matches a later
 * pointer that reuses its id: it is pruned at the next pointerdown. When the last OPEN scrim unmounts, the record is
 * cleared, unless another mounted in its place in the same commit (the swap a tap has to survive). Only open sheets are
 * counted (`ScrimMounted` lives inside the portal, which holds nothing while a sheet is closed); a count of every mounted
 * `SheetContent` never reached zero, because the site nav's sheet is always in the tree.
 */
const scrimPointers = new Map<number, number>()
let scrimTap: { id: number; x: number; y: number; t: number; moved: boolean } | null = null
let scrimsMounted = 0
/** How far a pointer may move between down and up and still be a tap, in CSS pixels. */
const TAP_SLOP = 10
/** How long a pointer may stay down and still be a tap, in ms; longer is a press, and older entries are pruned. */
const TAP_MAX_MS = 1000

function scrimPointerDown(e: React.PointerEvent): void {
  for (const [id, t] of scrimPointers) if (e.timeStamp - t > TAP_MAX_MS) scrimPointers.delete(id)
  scrimPointers.set(e.pointerId, e.timeStamp)
  // The primary button only, and no ctrl-click: Radix's Dialog vetoes the rest as an outside press (a right-click on the
  // scrim opens a context menu, it does not dismiss), so the scrim does too.
  const primary = e.button === 0 && !e.ctrlKey
  scrimTap = scrimPointers.size === 1 && primary ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, moved: false } : null
}

/** A pointer moving past `TAP_SLOP` from where it went down is a drag, not a tap. Read from the moves, never from the
 *  pointerup: Mobile Safari reports a touch's pointerup at clientX/clientY 0,0 (every iOS Simulator log), which read as
 *  a 200 px move and refused real taps (run 44046541702). */
function scrimPointerMove(e: React.PointerEvent): void {
  const tap = scrimTap
  if (!tap || tap.id !== e.pointerId || tap.moved) return
  if (Math.abs(e.clientX - tap.x) > TAP_SLOP || Math.abs(e.clientY - tap.y) > TAP_SLOP) tap.moved = true
}

/** Whether this pointerup completes a tap; it consumes the record either way. */
function scrimPointerUp(e: React.PointerEvent): boolean {
  scrimPointers.delete(e.pointerId)
  const tap = scrimTap
  if (!tap || tap.id !== e.pointerId) return false
  scrimTap = null
  if (scrimPointers.size > 0) return false
  if (e.timeStamp - tap.t > TAP_MAX_MS) return false
  return !tap.moved
}

function scrimPointerCancel(e: React.PointerEvent): void {
  scrimPointers.delete(e.pointerId)
  scrimTap = null
}

/**
 * A LAYER ABOVE THE SHEET OWNS THE TAP. When a modal menu or Select is open inside a sheet, Radix tells only the highest
 * layer that disables outside pointer events about a press outside it, and marks every layer below with an inline
 * `pointer-events: none` (@radix-ui/react-dismissable-layer). A tap on the scrim then closes the menu and must leave the
 * sheet open, as it does without this file's scrim path (maker-checker on PR #3278: Settings' Selects, the Library's
 * menu). So the sheet's own content reading `pointer-events: none` means the tap is not the sheet's.
 */
function layerAbove(content: HTMLElement | null): boolean {
  return content?.style.pointerEvents === "none"
}

/** A scrim mounted; the returned function is its unmount. */
function scrimMounted(): () => void {
  scrimsMounted++
  return () => {
    scrimsMounted--
    queueMicrotask(() => {
      if (scrimsMounted > 0) return
      scrimPointers.clear()
      scrimTap = null
    })
  }
}

/** Counts an open scrim for as long as it is in the page; rendered inside the portal next to the overlay. */
function ScrimMounted() {
  React.useEffect(() => scrimMounted(), [])
  return null
}

/** For tests: forget every pointer, as a fresh page would. */
export function resetScrimPointers(): void {
  scrimPointers.clear()
  scrimTap = null
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  overlay = true,
  overlayClassName,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: "top" | "right" | "bottom" | "left"
  showCloseButton?: boolean
  /** Render the dimming backdrop. Set false for a non-modal sheet (`modal={false}`
   * on the Root) so the page behind stays interactive and is NOT scroll-locked —
   * a modal scroll-lock lingers on iOS Safari and freezes the surface behind. */
  overlay?: boolean
  /** Extra classes for the backdrop — e.g. switching its fade-in off. */
  overlayClassName?: string
}) {
  // FOCUS GOES BACK TO WHAT OPENED THE SHEET (focus-return.ts `useFocusHandBack`, shared with dialog).
  const { onOpenAutoFocus, onCloseAutoFocus, onPointerDownOutside, onInteractOutside } = props
  const handBack = useFocusHandBack({ onOpenAutoFocus, onCloseAutoFocus })
  // A TAP ON THE SCRIM IS AN OUTSIDE TAP FROM THE SHEET'S FIRST FRAME, AND IT IS READ FROM THE POINTER, NOT FROM A CLICK.
  // Radix starts listening for a pointer down outside the dialog only a `setTimeout(0)` after it mounts
  // (@radix-ui/react-dismissable-layer), and on touch it waits for the `click` that follows. A sheet that mounts already in
  // place has no motion to hide that gap: a lazy panel's real sheet replaces its loading sheet with the enter animation off
  // (`PanelLoader`), so the scrim a finger went down on is gone before the finger lifts. Mobile Safari then sends no `click`
  // at all (the iOS Simulator logged pointerdown, touchstart, pointerup, touchend and nothing after, on every lost tap), and
  // a phone's deck tap on a just-loaded Library did nothing (e2e/back-gesture.spec.ts:172; the iOS deck-tap probe).
  // So the tap is the pointer's own sequence. A scrim's pointers are tracked OUTSIDE any one sheet (`scrimPointers`), so a
  // pointerup on the scrim that replaced it completes the tap; a moved, held, canceled or second finger is not a tap.
  // The tap is put through the SAME decision Radix would have made: the caller's `onPointerDownOutside` and
  // `onInteractOutside` see an outside event, and the sheet closes through Radix's own Close only if neither prevented it.
  // When Radix reports the tap first (a mouse, once it listens), it decides and the record is dropped; when it reports the
  // same tap after this did (its touch path, on the click) and this path CLOSED the sheet, its report is prevented and not
  // passed on, so the sheet never closes twice. A tap the caller kept is not claimed, so Radix's later report of it reaches
  // the caller again (see KNOWN LIMITS below).
  const contentRef = React.useRef<HTMLDivElement | null>(null)
  const closeRef = React.useRef<HTMLButtonElement | null>(null)
  const decided = React.useRef(false)
  type Outside = Parameters<NonNullable<typeof onPointerDownOutside>>[0]
  // One ref callback for the sheet's life, not a new one each render (React 19 detaches and reattaches a new callback, and
  // Radix's composed refs re-run). A caller's own ref (a prop in React 19) still gets the element.
  const callerRef = (props as { ref?: React.Ref<HTMLDivElement> }).ref
  const [contentNode, setContentNode] = React.useState<HTMLDivElement | null>(null)
  const setContent = React.useCallback(
    (el: HTMLDivElement | null) => {
      contentRef.current = el
      setContentNode(el)
      if (typeof callerRef === "function") callerRef(el)
      else if (callerRef) (callerRef as React.MutableRefObject<HTMLDivElement | null>).current = el
    },
    [callerRef]
  )
  // THE SETTLED SIGNAL: `data-settled` is on the panel once it is open AND its own slide-in has finished, and off from the
  // moment it starts to close. A press made while the panel still moves can land where a control used to be; a caller or a
  // test that waits for `data-settled` presses once, on a control that has stopped moving (the F10 rule).
  React.useEffect(() => {
    const el = contentNode
    if (!el) return
    let gen = 0
    const sync = () => {
      const g = ++gen
      delete el.dataset.settled
      if (el.getAttribute("data-state") !== "open") return
      const moving = el.getAnimations?.() ?? []
      void Promise.all(moving.map((a) => a.finished.catch(() => undefined))).then(() => {
        if (g === gen && el.getAttribute("data-state") === "open") el.dataset.settled = ""
      })
    }
    sync()
    const watch = new MutationObserver(sync)
    watch.observe(el, { attributes: true, attributeFilter: ["data-state"] })
    return () => {
      gen++
      watch.disconnect()
    }
  }, [contentNode])
  // A phone bottom sheet closes on a swipe down from its header (engineering/motion.md rule 10), through the same
  // hidden Close a scrim tap uses, so Radix decides the close and focus returns as for any other close.
  useSwipeDismiss(contentNode, side === "bottom", () => closeRef.current?.click())
  // Publish the keyboard's height while a bottom sheet is open, so the box above can stand clear of it. Open means its
  // box is in the page: SheetContent's body also runs for a closed sheet (a kept-mounted drawer, a sheet per row), and a
  // listener that outlives the sheet is the cost keyboard-inset.ts refuses (the code review of #4421).
  useKeyboardInset(side === "bottom" && contentNode !== null)
  // The page holds still under an open bottom drawer on a touch screen (page-pin.ts `usePagePin`); a sheet with no backdrop leaves the page live, so it does not pin. It holds its layout through the tap
  // that ends the typing, by the panels' own code (`useSheetTapHold`).
  usePagePin(side === "bottom" && overlay !== false && contentNode !== null)
  useSheetTapHold(side === "bottom" && contentNode !== null)
  // KNOWN LIMITS of the scrim path, found in review (#3418); no caller in the tree meets any today:
  //  - The close below is a real click on the hidden Close, and React bubbles it through this sheet's
  //    React parents. A parent `onClick` around a <Sheet> hears it, and in a real browser it can also
  //    hear the browser's own click on the fading scrim: two clicks for one tap. Do not toggle on a
  //    click from a sheet's parent; use `onOpenChange`.
  //  - When a caller keeps the sheet open (preventDefault) and the browser's click follows, Radix reports
  //    the same tap again, so the caller's outside handlers run twice for it and must give the same
  //    answer. (A kept tap claims nothing, so it never swallows a later press: panel-scrim.test.tsx.)
  //  - The synthetic event has no `target` and carries a `pointerup` in `detail.originalEvent`: a caller
  //    must not read either.
  //  Stopping the click's propagation would fix the first, but it would also keep the click from the
  //  document, where Radix's one-shot touch listener waits: not worth it without a caller that needs it.
  const onScrimPointerUp = (e: React.PointerEvent) => {
    if (!scrimPointerUp(e)) return
    if (contentRef.current?.getAttribute("data-state") !== "open") return
    if (layerAbove(contentRef.current)) return
    const outside = new CustomEvent("dismissableLayer.pointerDownOutside", { bubbles: false, cancelable: true, detail: { originalEvent: e.nativeEvent } })
    onPointerDownOutside?.(outside as unknown as Outside)
    onInteractOutside?.(outside as unknown as Outside)
    if (outside.defaultPrevented) return
    // Claim the tap only now, as it closes: Radix's own report of it (a click on touch) is then dropped, not
    // handed to the caller a second time. A tap the caller kept claims nothing, so it swallows no later press.
    decided.current = true
    closeRef.current?.click()
  }
  return (
    <SheetPortal>
      {overlay && <ScrimMounted />}
      {overlay && (
        <SheetOverlay
          className={overlayClassName}
          onPointerDown={(e) => {
            decided.current = false
            scrimPointerDown(e)
            if (layerAbove(contentRef.current)) scrimTap = null
          }}
          onPointerMove={scrimPointerMove}
          onPointerUp={onScrimPointerUp}
          onPointerCancel={scrimPointerCancel}
        />
      )}
      <SheetPrimitive.Content
        // NO DESCRIPTION ON THE DIALOG. On an iPhone, VoiceOver read a dialog's description again after every
        // control inside it (owner, PR #3108: "Run a command or jump somewhere in the Studio" after each
        // palette row). So a dialog is named, not described: a visible description stays on screen and is
        // reached by swiping, but is not wired as the dialog's `aria-describedby`. A caller can still pass
        // one; an AlertDialog (ui/alert-dialog.tsx) keeps Radix's, because there the text IS the question.
        // engineering/gotchas/studio-playground.md "A dialog's description is read after every control".
        aria-describedby={undefined}
        data-slot="sheet-content"
        className={cn(
          // lx-ui carries the scoped reset (tailwind.css) into the Radix portal,
          // which mounts outside the island root. Keep first.
          "lx-ui",
          sheetBox(side),
          className
        )}
        {...props}
        ref={setContent}
        onPointerDownOutside={(e) => {
          // This tap was already decided on the scrim's pointerup: Radix's later report of it changes nothing.
          if (decided.current) {
            e.preventDefault()
            return
          }
          // Radix saw this tap first: it decides, and the scrim's record stands down.
          scrimTap = null
          onPointerDownOutside?.(e)
        }}
        onInteractOutside={(e) => {
          if (decided.current) {
            decided.current = false
            e.preventDefault()
            return
          }
          onInteractOutside?.(e)
        }}
        onOpenAutoFocus={(e) => {
          // A tap decided on the scrim that Radix never reported (no click came) is not carried into the next opening.
          decided.current = false
          handBack.onOpenAutoFocus(e)
        }}
        onCloseAutoFocus={handBack.onCloseAutoFocus}
      >
        {children}
        {/* The scrim's close (above): Radix's own Close, so a close it makes is reported as Radix reports any. */}
        <SheetPrimitive.Close ref={closeRef} hidden tabIndex={-1} aria-hidden="true" />
        {/* DEVIATION from the vendored base, matching `dialog.tsx`: on a coarse
            pointer the close grows to a 44×44 target with the glyph left exactly
            where it was. See that file for the reasoning. (#1211)

            SECOND DEVIATION: the BASE target is 24×24, not the vendored bare 16px
            glyph. `pointer-coarse` covers a phone, but the mobile menu is also the
            navigation at a 390px-wide window on a laptop — a FINE pointer, where the
            close stayed 16×16 and missed WCAG 2.2's 2.5.8 minimum (measured with axe
            `target-size` on the opened menu, which is a surface no first-paint scan
            reaches). `top-3 right-3` + `size-6` re-centers a 24px box on the glyph's
            old position, so nothing moves. */}
        {showCloseButton && (
          <SheetPrimitive.Close className="absolute top-3 right-3 grid size-6 place-items-center rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none data-[state=open]:bg-secondary pointer-coarse:top-0.5 pointer-coarse:right-0.5 pointer-coarse:grid pointer-coarse:size-11 pointer-coarse:place-items-center">
            <XIcon className="size-4" />
            <span className="sr-only">Close</span>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Content>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-1.5 p-4", className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      // No margin to push it down: give the body `flex-1 min-h-0` (a ScrollArea for a long body) and the footer sits at
      // the sheet's bottom (SKILL.md, Compose it).
      className={cn("flex flex-col gap-2 p-4", className)}
      {...props}
    />
  )
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Title>) {
  const persistentIds = usePersistentIds()
  return (
    <SheetPrimitive.Title
      // Inside a PersistentSurface the dialog element is ours, so its label ids are too.
      {...(persistentIds ? { id: persistentIds.titleId } : {})}
      data-slot="sheet-title"
      className={cn("font-semibold text-foreground", className)}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
}
