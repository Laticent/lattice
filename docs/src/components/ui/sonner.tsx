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
import { PHONE_QUERY } from "@/lib/notify"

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
//      and its SubContent, Popover — sits at `z-[1000000000]`, one above the toaster. A new popup
//      primitive follows the same rule. `TapAway` stays at `z-[49]`, under the popup it closes, and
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
//     (`PHONE_QUERY`, Sonner's own phone breakpoint). While a sheet is open on a phone, the toaster moves to the top:
//     a bottom sheet keeps its rows at the bottom, and a toast already up when the sheet opened dropped onto them and
//     took their taps (the checker's repro, 2026-12-18: Undo over Share's "Webpage" row). Live, so a toast already
//     up moves too; Present is no sheet, and its bottom stays clear above the dock. A message whose surface needs
//     another place still asks for it (`notify(…, { position })`). A phone's toasts rise over the software keyboard
//     (`--kb`, measured by ui/panel.tsx `useKeyboardInset`, the one reading the sheets already share), and the
//     Studio's and Playground's over what sits at the bottom (studio/toast-lift.ts).
function usePhone(): boolean {
  // Read at first render, so a toast raised at boot on a phone (a storage sticky) starts bottom-center, not bottom-right.
  const [phone, setPhone] = React.useState(() => typeof window !== "undefined" && !!window.matchMedia?.(PHONE_QUERY).matches)
  React.useEffect(() => {
    const mq = window.matchMedia?.(PHONE_QUERY)
    if (!mq) return
    const read = () => setPhone(mq.matches)
    read()
    mq.addEventListener("change", read)
    return () => mq.removeEventListener("change", read)
  }, [])
  return phone
}

/** A sheet is open: a Radix one (ui/sheet.tsx) or a persistent one (ui/persistent-surface.tsx, the Share sheet). Each
 *  is a child of <body>, so <body>'s own children and each sheet's `data-state` are all that is watched: cheap, and
 *  typing in an editor never wakes it. Only on a phone, where a toast spans the width. */
const SHEET = '[data-slot="sheet-content"], [data-slot="persistent-surface-box"]'
const OPEN_SHEET = '[data-slot="sheet-content"][data-state="open"], [data-slot="persistent-surface-box"][data-state="open"]'
function useSheetOpen(active: boolean): boolean {
  const [open, setOpen] = React.useState(false)
  React.useEffect(() => {
    if (!active || typeof MutationObserver === "undefined") return setOpen(false)
    const read = () => setOpen(!!document.querySelector(OPEN_SHEET))
    // A sheet closing flips data-state before its portal leaves, so each sheet's own state is watched too.
    const state = new MutationObserver(read)
    const sync = () => {
      state.disconnect()
      for (const el of document.querySelectorAll(SHEET)) state.observe(el, { attributes: true, attributeFilter: ["data-state"] })
      read()
    }
    const body = new MutationObserver(sync)
    body.observe(document.body, { childList: true })
    sync()
    return () => {
      body.disconnect()
      state.disconnect()
    }
  }, [active])
  return open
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
    const read = () => {
      clearTimeout(pending)
      pending = window.setTimeout(() => setTyping(editing(document.activeElement)))
    }
    read()
    document.addEventListener("focusin", read)
    document.addEventListener("focusout", read)
    return () => {
      clearTimeout(pending)
      document.removeEventListener("focusin", read)
      document.removeEventListener("focusout", read)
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

const Toaster = ({ mobileOffset, ...props }: ToasterProps) => {
  const mode = useMode() // (1) data-mode, not next-themes
  const phone = usePhone()
  const sheet = useSheetOpen(phone)
  // Measured only while a field has focus: a software keyboard is up only then, and the reading also pins `--vvh`,
  // which a sheet should otherwise leave to its `100dvh` fallback (ui/panel.tsx).
  useKeyboardInset(useTyping(phone))

  return (
    <Sonner
      theme={mode}
      className="toaster group lx-ui"
      position={phone ? (sheet ? "top-center" : "bottom-center") : "bottom-right"} // (5)
      // A phone's toast stands clear of the notch or Dynamic Island at the top, and of the home indicator at the bottom,
      // in a home-screen install (`viewport-fit=cover`). A host's own offsets (the Studio's lift) win, key by key.
      mobileOffset={
        typeof mobileOffset === "string" || typeof mobileOffset === "number"
          ? mobileOffset
          : {
              top: "calc(16px + env(safe-area-inset-top, 0px))",
              bottom: "calc(16px + max(env(safe-area-inset-bottom, 0px), var(--kb, 0px)))",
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
          toast: "group/toast !gap-2.5 !px-3.5 !py-3 !text-[13px] !shadow-[0_6px_20px_color-mix(in_srgb,var(--text-heading)_14%,transparent)] ![--y:translateY(calc(var(--lift)*var(--offset)))]",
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
  )
}

export { Toaster }
