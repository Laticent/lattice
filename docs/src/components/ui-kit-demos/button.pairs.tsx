import { ArrowUpRightIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Pair, Pairs } from "./pairs"

export default function ButtonPairs() {
  return (
    <Pairs>
      <Pair good="Fill one button. The eye goes straight to it." bad="Two filled buttons compete, so neither leads.">
        <>
          <Button variant="outline">Cancel</Button>
          <Button>Save</Button>
        </>
        <>
          <Button>Cancel</Button>
          <Button>Save</Button>
        </>
      </Pair>
      <Pair good="Name the action. It makes sense read alone." bad="“OK” makes people reread the question.">
        <Button>Send Invoice</Button>
        <Button>OK</Button>
      </Pair>
      <Pair good="Use a link to go somewhere. It can open in a new tab." bad="A button that only navigates cannot open in a new tab.">
        <Button asChild variant="link">
          <a href="#pick">
            Open the Report <ArrowUpRightIcon />
          </a>
        </Button>
        <Button>Go to Report</Button>
      </Pair>
    </Pairs>
  )
}
