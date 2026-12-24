import { Label } from "@/components/ui/label"
import { Stack } from "@/components/ui/stack"
import { Switch } from "@/components/ui/switch"

export default function StackSettingsDemo() {
  return (
    <Stack direction="row" justify="between" gap="4" className="w-full max-w-md rounded-lg border p-4">
      <Stack gap="1">
        <Label htmlFor="stack-2fa">Two-step sign-in</Label>
        <p id="stack-2fa-help" className="text-sm text-muted-foreground">
          Ask for a code on a new device.
        </p>
      </Stack>
      <Switch id="stack-2fa" aria-describedby="stack-2fa-help" defaultChecked />
    </Stack>
  )
}
