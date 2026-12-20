import { Inbox as InboxIcon, Star } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Stack } from "@/components/ui/stack"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { type Message, shortDate } from "@/data"
import { cn } from "@/lib/utils"
import { Avatar } from "./Avatar"
import { MessageActionsMenu } from "./MessageActionsMenu"
import type { Density, Filter, MessageAction } from "./types"

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "starred", label: "Starred" },
]

export function MessageList({
  messages,
  selectedId,
  filter,
  unreadCount,
  density,
  onFilterChange,
  onOpen,
  onAction,
}: {
  messages: Message[]
  selectedId: string | null
  filter: Filter
  unreadCount: number
  density: Density
  onFilterChange: (f: Filter) => void
  onOpen: (id: string) => void
  onAction: (action: MessageAction, id: string) => void
}) {
  const compact = density === "compact"
  return (
    <Stack gap="0" className="h-full min-h-0">
      <Stack gap="3" className="border-b border-border px-4 py-3">
        <Stack direction="row" justify="between" align="baseline">
          <h1 className="text-lg font-semibold text-[var(--text-heading)]">Inbox</h1>
          <span className="text-xs text-muted-foreground">
            {unreadCount === 0 ? "All caught up" : `${unreadCount} unread`}
          </span>
        </Stack>
        <ToggleGroup
          type="single"
          variant="segment"
          aria-label="Filter messages"
          value={filter}
          onValueChange={(v) => v && onFilterChange(v as Filter)}
        >
          {FILTERS.map((f) => (
            <ToggleGroupItem key={f.value} value={f.value} variant="segment" className="flex-1">
              {f.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Stack>

      {messages.length === 0 ? (
        <Stack align="center" justify="center" gap="2" className="flex-1 px-6 py-16 text-center">
          <InboxIcon className="size-8 text-muted-foreground" aria-hidden />
          <p className="text-sm font-medium text-[var(--text-heading)]">Nothing here</p>
          <p className="text-sm text-muted-foreground">
            {filter === "unread" ? "You've read everything." : filter === "starred" ? "Star a message to find it here." : "Your inbox is empty."}
          </p>
        </Stack>
      ) : (
        <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:block!">
          <Stack as="ul" gap="0" aria-label="Messages">
            {messages.map((m) => {
              const selected = m.id === selectedId
              return (
                <li
                  key={m.id}
                  className={cn(
                    "relative border-b border-border transition-colors",
                    selected ? "bg-primary/10" : "hover:bg-accent",
                  )}
                >
                  {selected && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-primary" />}
                  <Stack direction="row" align="start" gap="3" className={cn("px-4", compact ? "py-2" : "py-3.5")}>
                    {!compact && <Avatar name={m.from} />}
                    <button
                      type="button"
                      onClick={() => onOpen(m.id)}
                      aria-current={selected ? "true" : undefined}
                      className="min-w-0 flex-1 cursor-pointer rounded-sm text-left outline-none focus-visible:ring-[length:var(--ctl-ring-width)] focus-visible:ring-[var(--ctl-ring)]"
                    >
                      <Stack gap={compact ? "0.5" : "1"}>
                        <Stack direction="row" gap="2" align="baseline" className="min-w-0">
                          <span
                            role={m.unread ? "img" : undefined}
                            aria-label={m.unread ? "Unread" : undefined}
                            aria-hidden={m.unread ? undefined : true}
                            className={cn("size-2 shrink-0 self-center rounded-full", m.unread ? "bg-primary" : "bg-transparent")}
                          />
                          <span
                            className={cn(
                              "min-w-0 flex-1 truncate text-sm",
                              m.unread ? "font-semibold text-[var(--text-heading)]" : "font-medium",
                            )}
                          >
                            {m.from}
                          </span>
                          {m.starred && <Star aria-label="Starred" className="size-3.5 shrink-0 self-center fill-current text-primary" />}
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{shortDate(m.date)}</span>
                        </Stack>
                        <span className={cn("truncate text-sm", m.unread ? "font-medium text-[var(--text-heading)]" : "text-foreground")}>
                          {m.subject}
                        </span>
                        {!compact && <span className="line-clamp-2 text-sm text-muted-foreground">{m.preview}</span>}
                        {m.labels.length > 0 && (
                          <Stack direction="row" gap="1.5" wrap className={compact ? "" : "pt-1"}>
                            {m.labels.map((l) => (
                              <Badge key={l} variant="outline">
                                {l}
                              </Badge>
                            ))}
                          </Stack>
                        )}
                      </Stack>
                    </button>
                    <MessageActionsMenu message={m} onAction={onAction} className="shrink-0" />
                  </Stack>
                </li>
              )
            })}
          </Stack>
        </ScrollArea>
      )}
    </Stack>
  )
}
