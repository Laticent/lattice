import { Mail, Moon, PenSquare, Search, Settings, Sun } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Stack } from "@/components/ui/stack"
import { Tip } from "@/components/ui/tooltip"

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

export function AppHeader({
  dark,
  isPhone,
  onSearch,
  onCompose,
  onSettings,
  onToggleDark,
}: {
  dark: boolean
  isPhone: boolean
  onSearch: () => void
  onCompose: () => void
  onSettings: () => void
  onToggleDark: () => void
}) {
  const coarse = "pointer-coarse:min-h-11 pointer-coarse:min-w-11"
  return (
    <Stack as="header" direction="row" justify="between" gap="3" className="h-14 shrink-0 border-b border-border bg-card px-3 md:px-4">
      <Stack direction="row" gap="2.5" className="min-w-0">
        <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground" aria-hidden>
          <Mail className="size-4" />
        </span>
        <span className="text-base font-semibold text-[var(--text-heading)]">Relay Mail</span>
      </Stack>

      {!isPhone && (
        <Button
          variant="outline"
          onClick={onSearch}
          className="w-full max-w-md flex-1 justify-start bg-background text-muted-foreground font-normal"
          aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
        >
          <Search />
          <span className="flex-1 text-left">Search mail</span>
          <KbdGroup>
            <Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd>
            <Kbd>K</Kbd>
          </KbdGroup>
        </Button>
      )}

      <Stack direction="row" gap="1">
        {isPhone && (
          <Tip label="Search">
            <Button variant="ghost" size="icon" aria-label="Search" onClick={onSearch} className={coarse}>
              <Search />
            </Button>
          </Tip>
        )}
        <Tip label={dark ? "Light mode" : "Dark mode"}>
          <Button variant="ghost" size="icon" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} onClick={onToggleDark} className={coarse}>
            {dark ? <Sun /> : <Moon />}
          </Button>
        </Tip>
        <Tip label="Settings">
          <Button variant="ghost" size="icon" aria-label="Settings" onClick={onSettings} className={coarse}>
            <Settings />
          </Button>
        </Tip>
        {isPhone ? (
          <Button size="icon" aria-label="Compose" onClick={onCompose} className={coarse}>
            <PenSquare />
          </Button>
        ) : (
          <Button onClick={onCompose}>
            <PenSquare />
            Compose
          </Button>
        )}
      </Stack>
    </Stack>
  )
}
