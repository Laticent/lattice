import { useRef, useState } from "react"
import { Inbox, Mail, Moon, PenSquare, Settings, Star, Sun } from "lucide-react"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command"
import type { Message } from "@/data"
import type { Filter } from "./types"

export function CommandPalette({
  open,
  onOpenChange,
  messages,
  dark,
  onOpenMessage,
  onCompose,
  onSettings,
  onFilter,
  onToggleDark,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  messages: Message[]
  dark: boolean
  onOpenMessage: (id: string) => void
  onCompose: () => void
  onSettings: () => void
  onFilter: (f: Filter) => void
  onToggleDark: () => void
}) {
  const [query, setQuery] = useState("")
  const listRef = useRef<HTMLDivElement>(null)
  // cmdk keeps the old scroll offset when the list shrinks, hiding the top match: reset it on each keystroke.
  const search = (q: string) => {
    setQuery(q)
    requestAnimationFrame(() => listRef.current?.scrollTo({ top: 0 }))
  }
  const run = (fn: () => void) => () => {
    onOpenChange(false)
    setQuery("")
    fn()
  }
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Search mail and commands">
      <CommandInput value={query} onValueChange={search} placeholder="Search messages, people or commands…" />
      <CommandList ref={listRef}>
        <CommandEmpty>No results.</CommandEmpty>
        <CommandGroup heading="Messages">
          {messages.map((m) => (
            <CommandItem
              key={m.id}
              value={`${m.from} ${m.subject} ${m.id}`}
              keywords={[m.email, ...m.labels]}
              onSelect={run(() => onOpenMessage(m.id))}
            >
              <Mail />
              <span className="truncate">
                <span className="font-medium">{m.from}</span>
                <span className="text-muted-foreground"> · {m.subject}</span>
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem onSelect={run(onCompose)}>
            <PenSquare />
            Compose new message
            <CommandShortcut>C</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={run(() => onFilter("unread"))}>
            <Inbox />
            Show unread
          </CommandItem>
          <CommandItem onSelect={run(() => onFilter("starred"))}>
            <Star />
            Show starred
          </CommandItem>
          <CommandItem onSelect={run(onToggleDark)}>
            {dark ? <Sun /> : <Moon />}
            {dark ? "Switch to light mode" : "Switch to dark mode"}
          </CommandItem>
          <CommandItem onSelect={run(onSettings)}>
            <Settings />
            Open settings
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
