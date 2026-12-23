import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export default function InputDemo() {
  return (
    <div className="grid w-full max-w-sm gap-4">
      <div className="grid gap-2">
        <Label htmlFor="title">Deck title</Label>
        <Input id="title" placeholder="Q3 board review" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="email">Share with</Label>
        <Input id="email" type="email" placeholder="name@company.com" aria-invalid="true" aria-describedby="email-error" />
        <p id="email-error" className="text-sm text-destructive">
          Enter an email address.
        </p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="owner">Owner</Label>
        <Input id="owner" value="Finance team" disabled readOnly />
      </div>
    </div>
  )
}
