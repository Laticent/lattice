import { Archive, ArrowLeft, Forward, Mail, MailOpen, Reply, Star, Trash2 } from "lucide-react"
import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Container } from "@/components/ui/container"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { Stack } from "@/components/ui/stack"
import { Toolbar } from "@/components/ui/toolbar"
import { Tip } from "@/components/ui/tooltip"
import { longDate, type Message } from "@/data"
import { cn } from "@/lib/utils"
import { Avatar } from "./Avatar"
import type { MessageAction } from "./types"

function IconAction({ label, onClick, children, pressed }: { label: string; onClick: () => void; children: ReactNode; pressed?: boolean }) {
  return (
    <Tip label={label}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
        className="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
      >
        {children}
      </Button>
    </Tip>
  )
}

export function ReadingPane({
  message,
  isPhone,
  onBack,
  onAction,
  onReply,
}: {
  message: Message | null
  isPhone: boolean
  onBack: () => void
  onAction: (action: MessageAction, id: string) => void
  onReply: (m: Message, mode: "reply" | "forward") => void
}) {
  if (!message) {
    return (
      <Stack align="center" justify="center" gap="2" className="h-full px-6 text-center">
        <Mail className="size-10 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium text-[var(--text-heading)]">No message selected</p>
        <p className="text-sm text-muted-foreground">Pick a message from the list to read it here.</p>
      </Stack>
    )
  }

  const m = message
  return (
    <Stack gap="0" className="h-full min-h-0">
      <Toolbar className="min-h-14 shrink-0">
        {isPhone && (
          <>
            <IconAction label="Back to inbox" onClick={onBack}>
              <ArrowLeft />
            </IconAction>
            <Separator orientation="vertical" className="h-5" />
          </>
        )}
        <IconAction label="Archive" onClick={() => onAction("archive", m.id)}>
          <Archive />
        </IconAction>
        <IconAction label={m.unread ? "Mark as read" : "Mark as unread"} onClick={() => onAction("toggle-unread", m.id)}>
          {m.unread ? <MailOpen /> : <Mail />}
        </IconAction>
        <IconAction label={m.starred ? "Remove star" : "Star"} pressed={m.starred} onClick={() => onAction("toggle-star", m.id)}>
          <Star className={cn(m.starred && "fill-current text-primary")} />
        </IconAction>
        <Separator orientation="vertical" className="h-5" />
        <IconAction label="Delete" onClick={() => onAction("delete", m.id)}>
          <Trash2 />
        </IconAction>
        <div className="flex-1" />
        <IconAction label="Reply" onClick={() => onReply(m, "reply")}>
          <Reply />
        </IconAction>
        <IconAction label="Forward" onClick={() => onReply(m, "forward")}>
          <Forward />
        </IconAction>
      </Toolbar>

      <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:block!">
        <Container size="prose" as="article" className="py-6 md:py-8">
          <Stack gap="6">
            <Stack gap="3">
              <h2 className="text-xl font-semibold leading-snug text-[var(--text-heading)] md:text-2xl">{m.subject}</h2>
              {m.labels.length > 0 && (
                <Stack direction="row" gap="1.5" wrap>
                  {m.labels.map((l) => (
                    <Badge key={l} variant="secondary">
                      {l}
                    </Badge>
                  ))}
                </Stack>
              )}
            </Stack>

            <Stack direction="row" gap="3" align="start">
              <Avatar name={m.from} className="size-10" />
              <Stack gap="0.5" className="min-w-0 flex-1">
                <Stack direction="row" justify="between" align="baseline" gap="3" wrap>
                  <span className="text-sm font-semibold text-[var(--text-heading)]">{m.from}</span>
                  <time dateTime={m.date} className="text-xs text-muted-foreground tabular-nums">
                    {longDate(m.date)}
                  </time>
                </Stack>
                <span className="truncate text-sm text-muted-foreground">{m.email}</span>
                <span className="text-xs text-muted-foreground">To: me</span>
              </Stack>
            </Stack>

            <Separator />

            <div className="whitespace-pre-line text-base leading-7 text-foreground">{m.body}</div>

            <Stack direction="row" gap="2" wrap className="pt-2">
              <Button variant="outline" onClick={() => onReply(m, "reply")}>
                <Reply />
                Reply
              </Button>
              <Button variant="outline" onClick={() => onReply(m, "forward")}>
                <Forward />
                Forward
              </Button>
            </Stack>
          </Stack>
        </Container>
      </ScrollArea>
    </Stack>
  )
}
