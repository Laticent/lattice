import { MailIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export default function InputIconDemo() {
  return (
    <form className="flex w-full max-w-sm gap-2" onSubmit={(e) => e.preventDefault()}>
      <div className="relative flex-1">
        <MailIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="email" aria-label="Email" placeholder="name@company.com" className="pl-9" />
      </div>
      <Button type="submit">Join</Button>
    </form>
  )
}
