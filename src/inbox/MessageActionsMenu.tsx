import { Archive, MailOpen, Mail, MoreHorizontal, Star, StarOff, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { Message } from "@/data"
import { cn } from "@/lib/utils"
import type { MessageAction } from "./types"

export function MessageActionsMenu({
  message,
  onAction,
  className,
}: {
  message: Message
  onAction: (action: MessageAction, id: string) => void
  className?: string
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Actions for “${message.subject}”`}
          className={cn("text-muted-foreground pointer-coarse:min-h-11 pointer-coarse:min-w-11", className)}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => onAction("archive", message.id)}>
          <Archive />
          Archive
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("toggle-unread", message.id)}>
          {message.unread ? <MailOpen /> : <Mail />}
          {message.unread ? "Mark as read" : "Mark as unread"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("toggle-star", message.id)}>
          {message.starred ? <StarOff /> : <Star />}
          {message.starred ? "Remove star" : "Star"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => onAction("delete", message.id)}>
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
