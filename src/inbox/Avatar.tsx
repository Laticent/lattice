import { initials } from "@/data"
import { cn } from "@/lib/utils"

/** Sender initials in a circle. The kit has no avatar, so this is hand-made. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-9 shrink-0 select-none items-center justify-center rounded-full bg-primary/12 text-xs font-semibold text-primary",
        className,
      )}
    >
      {initials(name)}
    </span>
  )
}
