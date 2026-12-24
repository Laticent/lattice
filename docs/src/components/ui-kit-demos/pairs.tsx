/** Two live versions side by side, the right one and the wrong one, for a lesson's "Do this, not that" (`<name>.pairs.tsx`). */

import { CheckIcon, XIcon } from "lucide-react"
import type { ReactNode } from "react"

export const Pairs = ({ children }: { children: ReactNode }) => <div className="kit-pairs">{children}</div>

export function Pair({ good, bad, children }: { good: string; bad: string; children: [ReactNode, ReactNode] }) {
  return (
    <div className="kit-pair">
      {[good, bad].map((why, i) => (
        <figure key={why} className={i ? "bad" : "good"}>
          <div>{children[i]}</div>
          <figcaption>
            <b>
              {i ? <XIcon aria-hidden="true" /> : <CheckIcon aria-hidden="true" />}
              {i ? "Don't" : "Do"}
            </b>
            {why}
          </figcaption>
        </figure>
      ))}
    </div>
  )
}
