"use client"

import { ChevronLeft, ChevronRight } from "lucide-react"
import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * A SETTINGS WINDOW: the pattern the Studio's Settings uses (engineering/decisions/2026-12-12-studio-settings-ia.md §3),
 * for any app. From 768px up, a list of sections on the left and the chosen section beside it (macOS System Settings).
 * On a phone the list fills the window and a tap pushes the section, with a Back button that returns to the list (iOS
 * Settings). The caller owns which section is open (`value`) and passes `phone` (usePhone()), so crossing the
 * breakpoint keeps the open section and everything inside it.
 *
 * FOCUS. On a phone the list unmounts when a section opens, so focus moves to the section's title
 * (`SettingsSectionTitle`, or any element with `data-settings-title`), and a screen reader announces where it landed;
 * Back returns focus to the row that opened it.
 */

export type SettingsSection = {
  id: string
  label: string
  /** A short state beside the name ("Not connected"); `warn` draws it in the accent. */
  status?: { text: string; tone?: "warn" }
}

export type SettingsGroup = {
  /** The heading over the group. A group of one whose name is its section's shows no heading. */
  label: string
  sections: SettingsSection[]
}

function SettingsWindow({
  groups,
  value,
  onValueChange,
  phone,
  title = "Settings",
  search,
  empty,
  className,
  children,
}: {
  groups: SettingsGroup[]
  /** The open section's id. On a phone, `null` shows the list. */
  value: string | null
  onValueChange: (id: string | null) => void
  /** Below 768px: pass `usePhone()`. */
  phone: boolean
  /** The window's name: the list's label, and the Back button's text on a phone. */
  title?: string
  /** A search field over the list (a docked field below it on a phone); the caller filters `groups`. */
  search?: React.ReactNode
  /** Shown in the list when `groups` is empty, as after a search that matched nothing. */
  empty?: React.ReactNode
  className?: string
  /** The open section's content. */
  children?: React.ReactNode
}) {
  const paneRef = React.useRef<HTMLDivElement>(null)
  const opener = React.useRef<string | null>(null)
  const showList = !phone || value === null
  const showSection = !phone || value !== null

  // A phone push lands on the section's title; Back lands on the row that opened it.
  React.useEffect(() => {
    if (!phone) return
    if (value !== null) paneRef.current?.querySelector<HTMLElement>("[data-settings-title]")?.focus({ preventScroll: true })
    else if (opener.current) document.querySelector<HTMLElement>(`[data-settings-nav="${CSS.escape(opener.current)}"]`)?.focus({ preventScroll: true })
  }, [phone, value])

  const open = (id: string) => {
    opener.current = id
    onValueChange(id)
  }

  const list = (
    <nav aria-label={`${title} sections`} className={cn("flex flex-col", phone ? "gap-4" : "gap-2")}>
      {!phone && search}
      {groups.map((g) => (
        <div key={g.label} className="flex flex-col">
          {g.sections.length === 1 && g.sections[0].label === g.label ? null : (
            <div className="px-2.5 pt-2 pb-1 text-xs font-semibold text-muted-foreground">{g.label}</div>
          )}
          <ul className={cn("flex flex-col", phone ? "overflow-hidden rounded-xl border border-border bg-card" : "gap-0.5")}>
            {g.sections.map((s) => {
              const active = !phone && s.id === value
              return (
                <li key={s.id} className={phone ? "border-b border-border last:border-b-0" : undefined}>
                  <button
                    type="button"
                    data-settings-nav={s.id}
                    aria-current={active ? "page" : undefined}
                    onClick={() => open(s.id)}
                    className={cn(
                      "flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-medium text-heading transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      phone && "min-h-11 rounded-none px-3.5",
                      active && "bg-primary text-primary-foreground hover:bg-primary"
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{s.label}</span>
                    {s.status ? (
                      <span className={cn("shrink-0 text-xs", active ? "text-primary-foreground" : s.status.tone === "warn" ? "font-semibold text-primary" : "text-muted-foreground")}>
                        {s.status.text}
                      </span>
                    ) : null}
                    {phone ? <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /> : null}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {!groups.length && empty ? <div className="px-2.5 py-6 text-center text-sm text-muted-foreground">{empty}</div> : null}
    </nav>
  )

  return (
    <div data-slot="settings-window" data-phone={phone ? "" : undefined} className={cn("flex min-h-0 flex-1", className)}>
      {showList ? (
        phone ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{list}</div>
            {search ? <div className="border-t border-border p-3">{search}</div> : null}
          </div>
        ) : (
          <div className="w-60 shrink-0 overflow-y-auto overscroll-contain border-r border-border bg-card p-2.5">{list}</div>
        )
      ) : null}
      {showSection ? (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {phone ? (
            <div className="border-b border-border p-2">
              <button
                type="button"
                onClick={() => onValueChange(null)}
                className="flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-medium text-primary hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
                {title}
              </button>
            </div>
          ) : null}
          <div ref={paneRef} data-slot="settings-pane" className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain", phone ? "p-5" : "p-6")}>
            {children}
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** A section's title at the top of its pane. On a phone it takes focus when the section opens. */
function SettingsSectionTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return <h2 data-settings-title="" tabIndex={-1} className={cn("pb-4 text-base font-semibold text-heading outline-none", className)} {...props} />
}

export { SettingsSectionTitle, SettingsWindow }
