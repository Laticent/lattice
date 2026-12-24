"use client"

import { ChevronLeft, ChevronRight } from "lucide-react"
import * as React from "react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { cn } from "@/lib/utils"

/**
 * AN APP'S ☰ MENU: one list, drawn as a dropdown from 768px up and as a bottom drawer on a phone, the pattern the
 * Studio's ☰ follows (engineering/decisions/2026-12-12-studio-settings-ia.md §4). Rows sit in groups; a row with
 * `rows` of its own DRILLS IN: the menu's contents swap for that level, with a Back row on top, the same at every
 * width (no side submenus). Pass `phone` (usePhone()) so both renderers draw from the one definition.
 */

export type AppMenuRow = {
  id: string
  label: string
  icon?: React.ReactNode
  /** A shortcut hint at the row's end ("⌘,"). Show the same keys wherever the shortcut is listed. */
  shortcut?: string
  /** A second line under the label (a tour's description). */
  description?: string
  onSelect?: () => void
  /** A level to drill into: the menu swaps to these rows, with Back on top. */
  rows?: AppMenuRow[]
}

export type AppMenuGroup = {
  /** The heading over the group; leave it out for the first group of everyday rows. */
  label?: string
  rows: AppMenuRow[]
}

function AppMenu({
  trigger,
  groups,
  phone,
  label = "Menu",
  open: openProp,
  onOpenChange,
  align = "end",
  className,
}: {
  /** The ☰ button, rendered as the trigger (asChild). Give an icon-only button an aria-label. */
  trigger: React.ReactElement
  groups: AppMenuGroup[]
  /** Below 768px: pass `usePhone()`. */
  phone: boolean
  /** The menu's name: the drawer's title on a phone, and the Back row's destination. */
  label?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Which edge of the trigger the dropdown lines up with: "end" for a menu button on the right, "start" on the left. */
  align?: "start" | "center" | "end"
  className?: string
}) {
  const [ownOpen, setOwnOpen] = React.useState(false)
  const open = openProp ?? ownOpen
  // The drilled-in row, or null for the top level. A closed menu always reopens at the top.
  const [level, setLevelState] = React.useState<AppMenuRow | null>(null)
  // Set by a drill or a Back: the rows under focus are gone, so the new level's first row takes focus. Not on opening,
  // where the menu focuses itself.
  const moved = React.useRef(false)
  const setLevel = (row: AppMenuRow | null) => {
    moved.current = true
    setLevelState(row)
  }
  const setOpen = (next: boolean) => {
    if (!next) {
      moved.current = false
      setLevelState(null)
    }
    if (openProp === undefined) setOwnOpen(next)
    onOpenChange?.(next)
  }
  const shown: AppMenuGroup[] = level ? [{ rows: level.rows ?? [] }] : groups
  // A CHOSEN ROW RUNS AFTER THE MENU HAS CLOSED and handed focus back to its trigger, not while its item unmounts: a
  // dialog the row opens then remembers the trigger and returns focus there on close. Run at once, it found no element
  // to return to and focus fell to <body> (the code review of #4421). The dropdown closes itself on a choice (Radix);
  // the drawer is closed here.
  const pending = React.useRef<AppMenuRow | null>(null)
  const choose = (row: AppMenuRow) => {
    if (row.rows) {
      setLevel(row)
      return
    }
    pending.current = row
    if (phone) setOpen(false)
  }
  // Radix moves focus to the trigger right after this callback returns, so the row runs on the next task.
  const runPending = () => {
    const row = pending.current
    pending.current = null
    if (row) setTimeout(() => row.onSelect?.(), 0)
  }

  if (phone) return <AppMenuDrawer {...{ trigger, label, open, setOpen, level, setLevel, shown, choose, moved, runPending, className }} />

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className={cn("min-w-56", className)}
        onCloseAutoFocus={runPending}
        onEscapeKeyDown={(e) => {
          // Escape steps out of a level before it closes the menu, as Back would, the same as the phone drawer.
          if (level) {
            e.preventDefault()
            setLevel(null)
          }
        }}
      >
        <DropdownLevel key={level?.id ?? "top"} level={level} label={label} shown={shown} choose={choose} back={() => setLevel(null)} focusFirst={moved.current} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** One level of the dropdown. Keyed on the level, so a drill hands focus to its first row instead of a row now gone. */
function DropdownLevel({ level, label, shown, choose, back, focusFirst }: { level: AppMenuRow | null; label: string; shown: AppMenuGroup[]; choose: (row: AppMenuRow) => void; back: () => void; focusFirst: boolean }) {
  const top = React.useRef<HTMLSpanElement>(null)
  React.useEffect(() => {
    if (focusFirst) top.current?.closest('[role="menu"]')?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [focusFirst])
  // `preventDefault` keeps the menu open: drilling and going back are moves inside it, not choices.
  const stay = (fn: () => void) => (e: Event) => {
    e.preventDefault()
    fn()
  }
  return (
    <>
      <span ref={top} hidden />
      {level ? (
        <>
          <DropdownMenuItem onSelect={stay(back)} className="font-medium">
            <ChevronLeft />
            {label}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {/* The level's name over its rows, as the drawer's title names it on a phone. */}
          <DropdownMenuLabel>{level.label}</DropdownMenuLabel>
        </>
      ) : null}
      {shown.map((g, i) => (
        <React.Fragment key={g.label ?? i}>
          {i > 0 ? <DropdownMenuSeparator /> : null}
          {g.label ? <DropdownMenuLabel>{g.label}</DropdownMenuLabel> : null}
          {g.rows.map((row) => (
            <DropdownMenuItem
              key={row.id}
              data-menu-row={row.id}
              aria-haspopup={row.rows ? "menu" : undefined}
              onSelect={row.rows ? stay(() => choose(row)) : () => choose(row)}
              className={row.description ? "flex-col items-start gap-0.5 py-2" : undefined}
            >
              {row.description ? (
                <>
                  <span className="font-medium">{row.label}</span>
                  <span className="text-xs text-muted-foreground in-data-[highlighted]:text-accent-foreground">{row.description}</span>
                </>
              ) : (
                <>
                  {row.icon}
                  <span className="min-w-0 flex-1 truncate">{row.label}</span>
                  {/* grow-0: the label is the flex-1 here; a growing shortcut would split the space and cut the label. */}
                  {row.shortcut ? <DropdownMenuShortcut className="grow-0">{row.shortcut}</DropdownMenuShortcut> : null}
                  {row.rows ? <ChevronRight className="text-muted-foreground" /> : null}
                </>
              )}
            </DropdownMenuItem>
          ))}
        </React.Fragment>
      ))}
    </>
  )
}

/** The phone renderer: the same rows as 44px buttons in a bottom sheet, a drill as a level with Back. No shortcut hints:
 *  a phone has no keyboard to press them on (ui-kit inbox round 2). */
function AppMenuDrawer({
  trigger,
  label,
  open,
  setOpen,
  level,
  setLevel,
  shown,
  choose,
  moved,
  runPending,
  className,
}: {
  trigger: React.ReactElement
  label: string
  open: boolean
  setOpen: (open: boolean) => void
  level: AppMenuRow | null
  setLevel: (row: AppMenuRow | null) => void
  shown: AppMenuGroup[]
  choose: (row: AppMenuRow) => void
  moved: React.RefObject<boolean>
  runPending: () => void
  className?: string
}) {
  const listRef = React.useRef<HTMLDivElement>(null)
  // A drill or a Back swaps the rows out from under the focused one: hand focus to the new level's first control.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-runs on each drill on purpose; `level` changes the rows it focuses.
  React.useEffect(() => {
    if (open && moved.current) listRef.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true })
  }, [open, level])
  const row = "flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-sm font-medium text-heading hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent
        side="bottom"
        className={cn("max-h-[85dvh] gap-0 rounded-t-2xl p-0", className)}
        onCloseAutoFocus={runPending}
        onEscapeKeyDown={(e) => {
          // Escape steps out of a level before it closes the menu, as Back would.
          if (level) {
            e.preventDefault()
            setLevel(null)
          }
        }}
      >
        <div className="flex min-h-11 items-center border-b border-border px-4 py-2">
          <SheetTitle className="text-sm font-semibold text-heading">{level ? level.label : label}</SheetTitle>
          <SheetDescription className="sr-only">{level ? `Choices under ${level.label}` : `The ${label} list`}</SheetDescription>
        </div>
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
          {level ? (
            <button type="button" onClick={() => setLevel(null)} className={cn(row, "border-b border-border text-primary")}>
              <ChevronLeft />
              {label}
            </button>
          ) : null}
          {shown.map((g, i) => (
            <div key={g.label ?? i} className={cn("flex flex-col py-1", i > 0 && "border-t border-border")}>
              {g.label ? <div className="px-4 pt-2 pb-1 text-xs font-semibold text-muted-foreground">{g.label}</div> : null}
              {g.rows.map((r) => (
                <button key={r.id} type="button" data-menu-row={r.id} aria-haspopup={r.rows ? "menu" : undefined} onClick={() => choose(r)} className={row}>
                  {r.icon}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{r.label}</span>
                    {r.description ? <span className="text-xs font-normal text-muted-foreground in-[button:hover]:text-accent-foreground">{r.description}</span> : null}
                  </span>
                  {r.rows ? <ChevronRight /> : null}
                </button>
              ))}
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}

export { AppMenu }
