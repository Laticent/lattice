import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { Toaster } from "@/components/ui/sonner"
import { Stack } from "@/components/ui/stack"
import { ME, type Message, SAMPLE_MESSAGES } from "@/data"
import { usePhone } from "@/hooks/use-media-query"
import { AppHeader } from "@/inbox/AppHeader"
import { CommandPalette } from "@/inbox/CommandPalette"
import { ComposeSurface, type Draft } from "@/inbox/ComposeSurface"
import { MessageList } from "@/inbox/MessageList"
import { ReadingPane } from "@/inbox/ReadingPane"
import { SettingsDialog } from "@/inbox/SettingsDialog"
import type { Filter, MessageAction, Settings } from "@/inbox/types"

const EMPTY_DRAFT: Draft = { to: "", subject: "", body: "" }

function readDark(): boolean {
  try {
    const saved = localStorage.getItem("inbox:mode")
    if (saved) return saved === "dark"
  } catch {
    /* storage blocked */
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
}

export default function App() {
  const isPhone = usePhone()
  const [messages, setMessages] = useState<Message[]>(SAMPLE_MESSAGES)
  const [removed, setRemoved] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState<Filter>("all")
  const [selectedId, setSelectedId] = useState<string | null>(SAMPLE_MESSAGES[0].id)
  const [phoneReading, setPhoneReading] = useState(false)
  const [dark, setDark] = useState(readDark)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [settings, setSettings] = useState<Settings>({
    density: "comfortable",
    notifications: true,
    signature: `${ME.name}\nNorthwind · Product`,
  })

  // SKILL.md "Set it up" step 5: dark mode is data-mode="dark" on <html>.
  useEffect(() => {
    document.documentElement.dataset.mode = dark ? "dark" : "light"
    try {
      localStorage.setItem("inbox:mode", dark ? "dark" : "light")
    } catch {
      /* storage blocked */
    }
  }, [dark])

  // Cmd-K / Ctrl-K opens the palette. The kit has no shortcut hook, so this is hand-made.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setPaletteOpen((o) => !o)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const inbox = useMemo(() => messages.filter((m) => !removed.has(m.id)), [messages, removed])
  const visible = useMemo(
    () => inbox.filter((m) => (filter === "unread" ? m.unread : filter === "starred" ? m.starred : true)),
    [inbox, filter],
  )
  const unreadCount = inbox.filter((m) => m.unread).length
  const selected = inbox.find((m) => m.id === selectedId) ?? null

  const open = useCallback((id: string) => {
    setSelectedId(id)
    setPhoneReading(true)
    setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, unread: false } : m)))
  }, [])

  const patch = (id: string, change: Partial<Message>) =>
    setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, ...change } : m)))

  const remove = (id: string, verb: "Archived" | "Deleted") => {
    const idx = visible.findIndex((m) => m.id === id)
    const next = visible[idx + 1] ?? visible[idx - 1] ?? null
    const wasSelected = selectedId === id
    setRemoved((r) => new Set(r).add(id))
    if (wasSelected) {
      setSelectedId(next?.id ?? null)
      setPhoneReading(false)
    }
    toast(verb, {
      description: messages.find((m) => m.id === id)?.subject,
      action: {
        label: "Undo",
        onClick: () => {
          setRemoved((r) => {
            const n = new Set(r)
            n.delete(id)
            return n
          })
          if (wasSelected) setSelectedId(id)
        },
      },
    })
  }

  const onAction = (action: MessageAction, id: string) => {
    const m = messages.find((x) => x.id === id)
    if (!m) return
    if (action === "archive") remove(id, "Archived")
    else if (action === "delete") remove(id, "Deleted")
    else if (action === "toggle-unread") patch(id, { unread: !m.unread })
    else if (action === "toggle-star") patch(id, { starred: !m.starred })
  }

  const withSignature = (body: string) => (settings.signature ? `${body}\n\n--\n${settings.signature}` : body)
  const compose = (d: Draft = EMPTY_DRAFT) => {
    setDraft({ ...d, body: withSignature(d.body) })
    setComposeOpen(true)
  }
  const reply = (m: Message, mode: "reply" | "forward") => {
    const quoted = `\n\nOn ${new Date(m.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${m.from} wrote:\n> ${m.body.split("\n").join("\n> ")}`
    compose(
      mode === "reply"
        ? { to: m.email, subject: `Re: ${m.subject}`, body: quoted }
        : { to: "", subject: `Fwd: ${m.subject}`, body: quoted },
    )
  }
  const send = (d: Draft) => {
    setComposeOpen(false)
    toast.success("Message sent", { description: d.to ? `To ${d.to}` : undefined })
  }

  const list = (
    <MessageList
      messages={visible}
      selectedId={isPhone ? null : selectedId}
      filter={filter}
      unreadCount={unreadCount}
      density={settings.density}
      onFilterChange={setFilter}
      onOpen={open}
      onAction={onAction}
    />
  )
  const pane = (
    <ReadingPane
      message={selected}
      isPhone={isPhone}
      onBack={() => setPhoneReading(false)}
      onAction={onAction}
      onReply={reply}
    />
  )

  return (
    <Stack gap="0" className="h-dvh bg-background text-foreground">
      <AppHeader
        dark={dark}
        isPhone={isPhone}
        onSearch={() => setPaletteOpen(true)}
        onCompose={() => compose()}
        onSettings={() => setSettingsOpen(true)}
        onToggleDark={() => setDark((d) => !d)}
      />

      <main className="min-h-0 flex-1">
        {isPhone ? (
          phoneReading && selected ? pane : list
        ) : (
          <ResizablePanelGroup className="h-full">
            <ResizablePanel defaultSize="38%" minSize={300} maxSize="60%" className="bg-card">
              {list}
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel minSize={360}>{pane}</ResizablePanel>
          </ResizablePanelGroup>
        )}
      </main>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        messages={inbox}
        dark={dark}
        onOpenMessage={open}
        onCompose={() => compose()}
        onSettings={() => setSettingsOpen(true)}
        onFilter={setFilter}
        onToggleDark={() => setDark((d) => !d)}
      />
      <ComposeSurface open={composeOpen} onOpenChange={setComposeOpen} initial={draft} isPhone={isPhone} onSend={send} />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} settings={settings} onChange={setSettings} />
      <Toaster />
    </Stack>
  )
}
