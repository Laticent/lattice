import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import * as React from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { useKeyboardInset } from "@/components/ui/keyboard-inset"
import { TOAST_PHONE_QUERY, TOAST_SIDEWAYS_QUERY, useToastReach } from "@/components/ui/toast-reach"

// The one toast primitive. Scaffolded from the canonical shadcn CLI
// (`shadcn add sonner`, style new-york) and adapted to this repo's stack — only
// where the canonical base assumes Next.js. Three deliberate deviations from the
// verbatim output, each marked below:
//
//   1. THEME — the shadcn base reads `useTheme()` from `next-themes`. This is an
//      Astro/Starlight site with no next-themes provider (adding it would always
//      report "system"); like every other `ui/` component here, we read the
//      repo's own `data-mode` attribute instead. Same one-line role, no new dep.
//   2. SURFACE — the theme's own surface, not an inverse pill: `--bg` behind `--text-heading`, ringed by `--border`,
//      so a toast is light in light mode and dark in dark, in every palette (no hex: tokens only, HARD RULES #3/#11).
//      It used to be the dark `--bg-inverse` capsule in both modes, which the owner read as a pill, not a toast
//      (2026-12-07). The card is the familiar shape: a small rectangle with 8px corners, an icon, one line, an
//      optional action, and a close button on a sticky only (6).
//   3. STACK DEPTH — the base ships Sonner's default of three visible toasts, as a
//      STACK. `lib/notify.ts` makes the same number a per-kind ceiling instead.
//
//   4. LAYERING — an open popup outranks a toast. Sonner draws its toaster at z-index 999999999,
//      and the shadcn popups drew at `z-50`, so a list, menu or popover opened while a toast was up
//      sat UNDER it. Measured at 390px: after a logo setting change, "Logo style · Undo" (y 770–828)
//      covered the color list's last visible rows, and a tap there went to the toast, closed the list
//      and chose nothing, or hit Undo. The open popup is what the reader is acting on; the toast is
//      ambient and is back the moment the popup closes. So every popup primitive — Select, DropdownMenu
//      and its SubContent, Popover — sits at `--z-popup`, one above the toaster, and so does Tooltip. A new
//      popup primitive follows the same rule (the z scale in tailwind.css :root). `TapAway` stays at `--z-tap-away`, under the popup it closes, and
//      the "Tappable over a modal" note below still holds for a long-lived MODAL: a toast stays
//      tappable over a dialog.
//      Pinned by e2e/popup-above-toast.spec.ts.
//
// Everything else — the typed variant `icons`, the `ToasterProps` passthrough —
// is the canonical base untouched. `lx-ui` carries the token reset into Sonner's
// document-root portal.

// (5) PLACE — the corner where a reader expects a toast: bottom-right on desktop and tablet, as VS Code puts it, and
//     bottom-center on a phone, where the toast spans the width (Sonner's phone layout) and sits under the thumb
//     (owner, 2026-12-18: "bottom right like vscode on desktop and tablet. on phone/mobile … bottom center or bottom
//     left"; at full width the two are the same box, so center). Sonner takes one `position`, so the width picks it
//     (`TOAST_PHONE_QUERY`, Sonner's own phone breakpoint, in ui/toast-reach.ts).
//
//     One exception: with the keyboard up, a phone's toast stands top-center (owner, 2026-12-19, event bf13810e: "in
//     situations where the keyboard has been raised toast should be shown top center on mobile phones"). The keyboard
//     fills the bottom, and a lift over it measured from the layout viewport left the toast behind the keys on a real
//     iPhone. Focus is the keyboard's signal (a phone shows it only while a field has focus), and the top offset
//     follows the visible area down as iOS scrolls it (`--vv-top`, from the one keyboard reader the sheets share:
//     ui/keyboard-inset.ts `useKeyboardInset`).
//
//     An open sheet never moves the toast: it makes room under it. A phone's sheet fills the screen below the app
//     header, so no toast fits above it; the toaster publishes how far its toasts reach up (`--toast-reach`,
//     ui/toast-reach.ts) and the sheet pads its bottom by that much (ui/panel.tsx `TOAST_ROOM`), so its rows and dock
//     end above the toast (the checker's repro, 2026-12-18: Undo dropped onto Share's "Webpage" row). Moving the toast to
//     the top while a sheet was open was rejected (owner, 2026-12-18, event 3da5ccef). The Studio's and Playground's
//     toasts rise over what sits at the bottom (studio/toast-lift.ts).
//
// (11) A PHONE HELD SIDEWAYS WITH THE KEYBOARD UP: NARROW, BESIDE SAFARI'S BAR (#4833). Wider than a phone's 600 px, it kept
//     its bottom-right place, all of it under the keys. About 85 px of the page still show, and Safari's own bar (the arrows
//     and the check mark) floats over the middle of them: x 132 to 742 of 874 on an iPhone 17 Pro. So the notice stands at
//     one end, narrow, its buttons over its words, without its icon, on the end away from the camera. From the top, not the keys: Safari
//     takes its bar out of the visible height, which then reads 16 px, so `--kb` ends above the bar. Decided by the keyboard covering the page,
//     not by focus, so a hardware keyboard leaves the notice in its corner.
//
//     The buttons come first because only what is visible takes a touch: below it the notice shows, and a touch goes to Safari's
//     bar. With a second tab open that is the top 16 px, and Undo under the words could be seen and not pressed (Simulator).
//
//     One fits, so all stand in the same place and one shows. A notice with a button that leaves on its own (Undo) comes first: hidden,
//     its time would run out unseen. Then a plain one. Then a sticky, which waits. The others are clear, not gone, so they are still
//     read out.
const NARROW_WIDTH = 120
const NARROW_CARD =
  "!grid !grid-cols-[1fr_auto] !items-start !gap-x-0 !gap-y-1 !p-1.5 !pt-[clamp(1px,calc(var(--vvh)-34px),5px)] !text-[12px] ![--y:translateY(0)] [&_[data-icon]]:!hidden [&_[data-description]]:sr-only [&_[data-title]]:line-clamp-2 [&_[data-content]]:!col-span-2 [&_[data-content]]:!row-start-2 [&_[data-button]]:!m-0 [&_[data-button]]:!h-6 [&_[data-button]]:!justify-center [&_[data-close-button]]:!col-start-2 [&_[data-close-button]]:!row-start-1"
// Only a sticky has a close button, and Sonner draws it before the words and the button.
const leaves = (part: string) => `.toaster:has([data-removed=false] > ${part}:not([data-close-button] ~ ${part}))`
const NARROW_ONE = `
  ${leaves("[data-button]")} [data-sonner-toast]:not(:has([data-button])),
  ${leaves("[data-content]")} [data-sonner-toast]:has([data-close-button]) { opacity: 0; pointer-events: none; }`

/** Whether `query` holds, kept up to date. Read at first render, so a toast raised at boot on a phone (a storage sticky) starts
 *  bottom-center, not bottom-right. */
function useMedia(query: string): boolean {
  const [holds, setHolds] = React.useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches)
  React.useEffect(() => {
    const mq = window.matchMedia?.(query)
    if (!mq) return
    const read = () => setHolds(mq.matches)
    read()
    mq.addEventListener("change", read)
    return () => mq.removeEventListener("change", read)
  }, [query])
  return holds
}

/** A text field, a text area or editable content has focus: the only time a phone shows its keyboard. */
function editing(el: Element | null): boolean {
  if (!el) return false
  if ((el as HTMLElement).isContentEditable || el.tagName === "TEXTAREA") return true
  return el.tagName === "INPUT" && !["button", "checkbox", "radio", "range", "submit", "reset", "color", "file"].includes((el as HTMLInputElement).type)
}
function useTyping(active: boolean): boolean {
  const [typing, setTyping] = React.useState(false)
  React.useEffect(() => {
    if (!active) return setTyping(false)
    // `focusout` fires before focus lands elsewhere, so read on the next task, when `activeElement` is settled. The
    // pending read is cleared on cleanup: one that landed after a width change would turn the reading back on.
    let pending = 0
    const read = (wait = 0) => {
      clearTimeout(pending)
      // A press on a panel's button that ended the typing is not over yet (`data-typing-held`, ui/touch-overlay-phone.ts). The
      // panel keeps its layout until it is, and so does the toast: moving, it would move the button from under the finger.
      pending = window.setTimeout(() => (document.querySelector("[data-typing-held]") ? read(50) : setTyping(editing(document.activeElement))), wait)
    }
    read()
    const moved = () => read()
    document.addEventListener("focusin", moved)
    document.addEventListener("focusout", moved)
    // A press on a toast leaves the field its focus. Taking it (WebKit does) closes the keyboard, the toast moves away under the
    // finger, and the press is lost.
    const keep = (e: MouseEvent) => {
      if (editing(document.activeElement) && (e.target as Element).closest?.("[data-sonner-toast]")) e.preventDefault()
    }
    document.addEventListener("mousedown", keep)
    return () => {
      clearTimeout(pending)
      document.removeEventListener("mousedown", keep)
      document.removeEventListener("focusin", moved)
      document.removeEventListener("focusout", moved)
    }
  }, [active])
  return typing
}

function useMode(): "light" | "dark" {
  const [mode, setMode] = React.useState<"light" | "dark">("light")
  React.useEffect(() => {
    const read = () =>
      setMode(document.documentElement.getAttribute("data-mode") === "dark" ? "dark" : "light")
    read()
    const obs = new MutationObserver(read)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode"] })
    return () => obs.disconnect()
  }, [])
  return mode
}

// (10) THE REGION IS NEVER EMPTY. An iPhone's VoiceOver reads the empty region once, and then misses the first notice put
// into it: it is on screen, and its Undo cannot be reached (iPhone Simulator, iOS 26.5, #4814). An empty box in it from the
// start is enough. It says nothing, and the region stays live, so a notice is still announced.
const neverEmpty = (region: HTMLElement | null) => region?.append(document.createElement("div"))

/** The keyboard covers the bottom of the page now, as ui/keyboard-inset.ts measures it. False with a hardware keyboard. */
function useKeyboardOver(active: boolean): boolean {
  const [over, setOver] = React.useState(false)
  React.useEffect(() => {
    const vv = window.visualViewport
    if (!active || !vv) return setOver(false)
    // Runs after `useKeyboardInset`'s own listener, which writes `--vvh` for the same event. Not `--kb`: that is 0 once iOS has
    // slid the view down to a field at the page's end.
    const root = document.documentElement
    const read = () => setOver(root.clientHeight - (Number.parseFloat(root.style.getPropertyValue("--vvh")) || root.clientHeight) > 60)
    read()
    vv.addEventListener("resize", read)
    return () => vv.removeEventListener("resize", read)
  }, [active])
  return over
}

/** A phone turned so its camera is at the right (`angle` 270): the free end of the strip is then the left one. */
const cameraAtRight = () => typeof screen !== "undefined" && screen.orientation?.angle === 270

/** Where the toasts stand: (5), and `narrow` is (11). */
function usePlace(): { position: NonNullable<ToasterProps["position"]>; narrow: boolean } {
  const phone = useMedia(TOAST_PHONE_QUERY)
  const sideways = useMedia(TOAST_SIDEWAYS_QUERY) && !phone
  // A phone shows its keyboard only while a field has focus, so focus is the keyboard.
  const keyboard = useTyping(phone || sideways)
  useKeyboardInset(keyboard)
  const narrow = useKeyboardOver(sideways && keyboard)
  if (phone) return { position: keyboard ? "top-center" : "bottom-center", narrow }
  if (narrow) return { position: cameraAtRight() ? "top-left" : "top-right", narrow }
  return { position: "bottom-right", narrow }
}

const Toaster = ({ mobileOffset, offset, ...props }: ToasterProps) => {
  const mode = useMode() // (1) data-mode, not next-themes
  const { position, narrow } = usePlace()
  useToastReach()

  return (
    <>
    {narrow && <style>{NARROW_ONE}</style>}
    <Sonner
      ref={neverEmpty} // (10)
      theme={mode}
      className="toaster group lx-ui"
      // (9) THE DIRECTION, READ WITHOUT LAYOUT. Left out, Sonner asks `getComputedStyle(<html>).direction` on every render of
      // this component, which makes the browser style and lay out everything changed so far: 0.1-0.25 s on a phone inside the
      // Studio's startup (2026-12-27-studio-phone-ready-freeze.md). The attribute is what sets it on every page we ship.
      dir={typeof document !== "undefined" && document.documentElement.getAttribute("dir") === "rtl" ? "rtl" : "ltr"}
      position={position}
      offset={narrow ? { top: "calc(clamp(0px, var(--vvh) - 34px, 4px) + var(--vv-top, 0px))", left: 6, right: 6 } : offset}
      // A phone's toast stands clear of the notch or Dynamic Island at the top, and of the home indicator at the bottom,
      // in a home-screen install (`viewport-fit=cover`). A host's own offsets (the Studio's lift) win, key by key.
      mobileOffset={
        typeof mobileOffset === "string" || typeof mobileOffset === "number"
          ? mobileOffset
          : {
              top: "calc(16px + env(safe-area-inset-top, 0px) + var(--vv-top, 0px))",
              bottom: "calc(16px + env(safe-area-inset-bottom, 0px))",
              ...mobileOffset,
            }
      }
      // (6) NO TOASTER-WIDE CLOSE X. lib/notify.ts asks for one on a sticky only: a notice that leaves on its own needs
      // no X beside it (a swipe still closes it, and it expires; Sonner's Esc only collapses the stack), and a sticky's X replaces the no-op "OK" it used to carry.
      // (3) THE STACK IS CAPPED AT ONE PILL PER KIND. Sonner's default is 3
      // (`VISIBLE_TOASTS_AMOUNT`, dist/index.mjs:411) and that three is a STACK — three
      // arbitrary messages, which is what a pile-up looks like. This three is not:
      // `lib/notify.ts` raises exactly three kinds (status · action · sticky), keeps one
      // slot each, and rewrites within a slot rather than adding to it. So the ceiling
      // is structural, and the common case on screen is one.
      //
      // It was briefly 2, on the belief that sticky and action could not both be up. They
      // can: the Playground's "this page is out of date" notice never expires by design,
      // and a draft-backup Undo lands beside it. Capping below the real worst case does
      // not prevent the third message — it HIDES one, `pointer-events: none`, and the one
      // it hides is the oldest, which is the affordance someone was reaching for.
      visibleToasts={3}
      // (4) EXPANDED, NOT STACKED — and this is only safe because of (3). Sonner's
      // collapsed stack zeroes the content of every toast but the front one
      // (`[data-expanded='false'][data-front='false'] > * { opacity: 0 }`), so a pill
      // behind another is an unreadable sliver that still accepts clicks. Measured: a
      // draft-backup Undo sitting behind a status message was a 4px edge with an
      // invisible button in it, which is a worse outcome than either being replaced or
      // being absent. The kernel's per-kind ceiling is what makes expanding sane —
      // with an unbounded stack this would have been a wall, with at most three kinds
      // it is at most three lines, and the common case is still one.
      expand
      icons={{
        success: <CircleCheckIcon className="size-5" />,
        info: <InfoIcon className="size-5" />,
        warning: <TriangleAlertIcon className="size-5" />,
        error: <OctagonXIcon className="size-5" />,
        loading: <Loader2Icon className="size-5 animate-spin" />,
      }}
      style={
        {
          // (2) the theme's surface, via the CSS vars Sonner reads for a default toast.
          // (7) THE CARD STANDS OFF THE PAGE. Its edge is the full `--border`, 3:1 or more against the page in every
          // palette (WCAG 1.4.11; the 45% edge it had measured 1.57:1). In dark mode the card is raised one step, to
          // `--bg-alt`, where a shadow alone barely shows; in light mode the shadow does that job.
          "--normal-bg": mode === "dark" ? "var(--bg-alt)" : "var(--bg)",
          "--normal-text": "var(--text-heading)",
          "--normal-border": "var(--border)",
          "--border-radius": "8px",
          // (3) Tappable over a modal. A Radix dialog sets `pointer-events: none` on <body>
          // while it is open, and the toaster lives in <body>, so a toast's button showed
          // and ignored every tap — measured on the iOS "<file> is ready · Save" toast
          // over the Share sheet (download-ios.js), where the tap fell through to the sheet.
          pointerEvents: "auto",
          ...(narrow && { "--width": `${NARROW_WIDTH}px` }), // (11)
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          // The card. `!` on each, because Sonner ships its own UNLAYERED `[data-sonner-toast]` rules and an
          // unlayered rule beats a layered Tailwind utility whatever its specificity (HARD RULE #26, and #1584's
          // invisible button label): written without `!` the class lands on the element and silently loses.
          // (8) IT FADES WHERE IT STANDS. Sonner slides a toast in from a full height below its place and out the same
          // way, and that path crossed the New slide door at 1440, 820 and 390 for 8 to 10 frames while the settled toast
          // stood clear of it (e2e/toast-clearance.spec.ts). So `--y` is the settled place in every state: a toast fades
          // in and out where it will stand, and still moves when the stack shifts (`--offset`) or a finger swipes it.
          toast: `group/toast ${narrow ? NARROW_CARD : "!gap-2.5 !px-3.5 !py-3 !text-[13px]"} !shadow-[0_6px_20px_color-mix(in_srgb,var(--text-heading)_14%,transparent)] ${narrow ? "" : "![--y:translateY(calc(var(--lift)*var(--offset)))]"}`,
          title: "!font-medium !leading-snug",
          // Sonner paints the description a hardcoded `#3f3f3f` (`#e8e8e8` under its dark theme); the theme's muted
          // ink reads on `--bg` in every palette. `whitespace-pre-line` keeps a multi-line description's lines:
          // Sonner renders it as a bare text node.
          description: "!text-[var(--text-muted)] whitespace-pre-line",
          // One tone per kind of news: the info mark for an event, the fail ink for an error. A 20px mark on a 28px square
          // washed in its own tone, so it reads as a mark, not a speck (owner, 2026-12-07). Sonner sizes the slot 16px
          // with negative margins: both overridden (`!`, as above).
          icon: "!size-7 !m-0 !justify-center !rounded-md text-[var(--info)] bg-[color-mix(in_srgb,var(--info)_14%,transparent)] group-data-[type=error]/toast:text-[var(--fail)] group-data-[type=error]/toast:bg-[color-mix(in_srgb,var(--fail)_14%,transparent)] [&_svg]:!m-0",
          // The one-tap affordance (Undo, Reload): the theme's accent, the size of a small button.
          actionButton:
            "!bg-[var(--accent)] hover:!opacity-90 !text-[var(--on-accent)] !rounded-md !px-2.5 !h-7 !text-[12px] !font-semibold transition-opacity",
          // The close button sits inside the card's corner, not on its edge, so the card stays a plain rectangle.
          closeButton:
            "!static !order-last ![transform:none] !size-6 !shrink-0 !border-0 !bg-transparent !text-[var(--text-muted)] hover:!text-[var(--text-heading)] hover:!bg-[color-mix(in_srgb,var(--text-heading)_8%,transparent)] !rounded-md",
        },
      }}
      {...props}
    />
    </>
  )
}

export { Toaster }
