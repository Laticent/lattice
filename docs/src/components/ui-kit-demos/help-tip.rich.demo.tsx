import { HelpTip } from "@/components/ui/help-tip"
import { Label } from "@/components/ui/label"

export default function HelpTipRichDemo() {
  return (
    <div className="flex items-center gap-2">
      <Label asChild>
        <span>Webhook Address</span>
      </Label>
      <HelpTip label="About Webhook Addresses" side="right" align="start">
        <p>
          We send a <code>POST</code> for each event. Your server must:
        </p>
        <ul className="list-disc pl-4">
          <li>use <strong>https</strong></li>
          <li>answer within 5 seconds</li>
        </ul>
      </HelpTip>
    </div>
  )
}
