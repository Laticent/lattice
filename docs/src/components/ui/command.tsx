import { Command as CommandPrimitive, useCommandState } from "cmdk"
import { SearchIcon } from "lucide-react"
import * as React from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

function Command({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        "flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground",
        className
      )}
      {...props}
    />
  )
}

function CommandDialog({
  title,
  children,
  className,
  style,
  showCloseButton = true,
  open,
  onOpenChange,
  defaultOpen,
  modal,
  ...commandProps
}: React.ComponentProps<typeof Command> & {
  /** Required, no default: a generic "Command Palette" is what a screen reader announced. Also names the
   *  search field (cmdk's `label`) unless the caller passes its own. */
  title: string
  /** No description on purpose: the palette's NAME says what it is, and VoiceOver on an iPhone read a
   *  palette's description again after every row's own (owner, #3108), so a dialog sentence here is noise.
   *  `aria-describedby` is set to nothing, which also tells Radix the omission is deliberate. */
  className?: string
  /** DEVIATION from the shadcn base: forwarded to `DialogContent`. The Studio's
   *  palette needs a keyboard offset that cannot silently fail to generate as a
   *  Tailwind arbitrary value — see CommandPalette. */
  style?: React.CSSProperties
  showCloseButton?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  defaultOpen?: boolean
  modal?: boolean
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} defaultOpen={defaultOpen} modal={modal}>
      <DialogContent
        className={cn("overflow-hidden p-0", className)}
        style={style}
        showCloseButton={showCloseButton}
        aria-describedby={undefined}
        // A palette opened from the keyboard many times a day appears and leaves at once (engineering/motion.md rule 4).
        still
      >
        {/* Inside DialogContent so Radix resolves aria-labelledby/-describedby. */}
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <Command
          label={title}
          className="**:data-[slot=command-input-wrapper]:h-12 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]]:px-2 [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5"
          {...commandProps}
        >
          {children}
        </Command>
      </DialogContent>
    </Dialog>
  )
}

function CommandInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    // DEVIATION from the shadcn base, and the one place this file departs from it.
    // The base pairs an `h-10` (40px) input with an `h-9` (36px) wrapper — a child
    // 4px taller than the box that contains it, so a focused field's ring clips top
    // and bottom. `CommandDialog` happens to paper over it by forcing both to h-12,
    // which is why it only shows on a bare `CommandInput` (reference-doc-ui). The
    // wrapper now sizes to its content and the input carries the height, so the two
    // cannot disagree again.
    //
    // `text-sm` is also gone rather than corrected: `.lx-ui input { font: inherit }`
    // (tailwind.css) outranks it, so every input in this app already renders at the
    // inherited 16px. Leaving a dead 14px declaration in place implies a size that
    // never applies — and 16px is what keeps iOS Safari from zooming the viewport on
    // focus, so the inherited value is the one we want anyway. Do not "restore" it.
    //
    // FOCUS: the WRAPPER shows it (its bottom rule turns the accent) and the field draws no
    // outline. Both rules live in native-widgets.css, keyed on these `data-slot`s, beside the
    // site-wide outline they opt out of: that outline sits 2px OUTSIDE the field, and the
    // dialog's `overflow-hidden` cut it off at the top, a gold box clipped on a real iPhone in
    // the site's search. CSS, not a class here, because this file loads at startup on every
    // page and the route budget counts its bytes.
    <div
      data-slot="command-input-wrapper"
      className="flex items-center gap-2 border-b px-3"
    >
      <SearchIcon className="size-4 shrink-0 opacity-50" />
      <CommandPrimitive.Input
        data-slot="command-input"
        className={cn(
          "flex h-11 w-full rounded-md bg-transparent outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        {...props}
      />
    </div>
  )
}

function CommandList({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.List>) {
  // A new search starts at the top. cmdk keeps the list's old scroll offset, so after a keystroke the best match could
  // sit above the fold, out of sight (ui-kit inbox round 1: scrollTop 88 with the top match hidden). Layout effect, so
  // the reset lands before paint.
  const search = useCommandState((state) => state.search)
  const list = React.useRef<HTMLDivElement | null>(null)
  const lastSearch = React.useRef(search)
  React.useLayoutEffect(() => {
    if (lastSearch.current === search) return
    lastSearch.current = search
    if (list.current) list.current.scrollTop = 0
  }, [search])
  const setRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      list.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref]
  )
  return (
    <CommandPrimitive.List
      ref={setRef}
      data-slot="command-list"
      className={cn(
        "max-h-[300px] scroll-py-1 overflow-x-hidden overflow-y-auto",
        className
      )}
      {...props}
    />
  )
}

function CommandEmpty({
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className="py-6 text-center text-sm"
      {...props}
    />
  )
}

function CommandGroup({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        "overflow-hidden p-1 text-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

function CommandSeparator({
  className,
  alwaysRender = false,
  ...props
}: React.ComponentProps<"div"> & { alwaysRender?: boolean }) {
  // Drawn here, not with cmdk's Separator: that one forces role="separator", and a listbox may
  // hold only options and groups, so axe flags every palette as a critical ARIA error. A rule
  // between groups is decoration, so it is hidden from assistive tech. Like cmdk's, it steps out
  // while the reader searches, unless `alwaysRender`.
  const searching = useCommandState((state) => state.search.length > 0)
  if (searching && !alwaysRender) return null
  return (
    // Full width by being a block child of the list, which has no side padding. A negative side
    // margin used to overhang it 4px each side into the list's overflow, which clipped it back.
    <div
      data-slot="command-separator"
      cmdk-separator=""
      role="none"
      aria-hidden="true"
      className={cn("h-px bg-border", className)}
      {...props}
    />
  )
}

function CommandItem({
  className,
  description,
  children,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Item> & {
  /** What choosing this row does, read by a screen reader after the row's name. Without one, VoiceOver
   *  fills the pause with its generic option hint. Carried by a hidden `role="note"` copy's `aria-label`,
   *  not text, so it never joins the row's search value or a test's text match (ui/tooltip.tsx). */
  description?: string
}) {
  const descId = React.useId()
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      aria-describedby={description ? descId : undefined}
      className={cn(
        "relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
        className
      )}
      {...props}
    >
      {children}
      {description ? <span id={descId} hidden role="note" aria-label={description} /> : null}
    </CommandPrimitive.Item>
  )
}

function CommandShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    // Pushed to the row's end by taking the free space and right-aligning its text, not by an auto
    // margin: the kit spaces with gap and padding only, and on Starlight pages a layered
    // `* { margin: 0 }` beat the auto margin, so the shortcut sat beside its label.
    // On the highlighted row it takes the row's ink: muted text on the hover surface measured 3.8:1 (cuoio light,
    // axe on the kit site's command demo), under the 4.5:1 its 12px needs.
    <span
      data-slot="command-shortcut"
      className={cn(
        "grow text-right text-xs tracking-widest text-muted-foreground in-data-[selected=true]:text-accent-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
}
