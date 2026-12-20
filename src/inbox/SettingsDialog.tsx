import { useId } from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Separator } from "@/components/ui/separator"
import { Stack } from "@/components/ui/stack"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import type { Density, Settings } from "./types"

export function SettingsDialog({
  open,
  onOpenChange,
  settings,
  onChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: Settings
  onChange: (s: Settings) => void
}) {
  const id = useId()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <Stack gap="6">
          <DialogHeader>
            <DialogTitle>Settings</DialogTitle>
            <DialogDescription>Changes apply right away.</DialogDescription>
          </DialogHeader>

          <Stack as="fieldset" gap="2">
            <legend className="pb-2 text-sm font-medium">Display density</legend>
            <RadioGroup
              value={settings.density}
              onValueChange={(v) => onChange({ ...settings, density: v as Density })}
              className="flex-wrap gap-1.5"
            >
              <RadioGroupItem value="comfortable" variant="chip">
                Comfortable
              </RadioGroupItem>
              <RadioGroupItem value="compact" variant="chip">
                Compact
              </RadioGroupItem>
            </RadioGroup>
          </Stack>

          <Separator />

          <Stack direction="row" justify="between" gap="4">
            <Stack gap="1">
              <Label htmlFor={`${id}-notify`}>Desktop notifications</Label>
              <span id={`${id}-notify-help`} className="text-sm text-muted-foreground">
                Get notified when new mail arrives.
              </span>
            </Stack>
            <Switch
              id={`${id}-notify`}
              aria-describedby={`${id}-notify-help`}
              checked={settings.notifications}
              onCheckedChange={(v) => onChange({ ...settings, notifications: v })}
            />
          </Stack>

          <Separator />

          <Stack gap="2">
            <Label htmlFor={`${id}-sig`}>Signature</Label>
            <Textarea
              id={`${id}-sig`}
              autosize
              maxRows={6}
              rows={3}
              aria-describedby={`${id}-sig-help`}
              value={settings.signature}
              onChange={(e) => onChange({ ...settings, signature: e.target.value })}
            />
            <span id={`${id}-sig-help`} className="text-sm text-muted-foreground">
              Added to the end of every new message.
            </span>
          </Stack>

          <DialogFooter showCloseButton />
        </Stack>
      </DialogContent>
    </Dialog>
  )
}
