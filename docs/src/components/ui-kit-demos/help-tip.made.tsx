import { HelpTip } from "@/components/ui/help-tip"

/** The help tip with its note below it, so the page's picture shows the words it explains too. */
export default function HelpTipMade() {
  return (
    <div className="flex items-center gap-2 text-sm">
      Keep me signed in
      <HelpTip label="About staying signed in" side="bottom" align="end">
        You stay signed in on this device for 30 days. Turn it off on a computer you share.
      </HelpTip>
    </div>
  )
}
