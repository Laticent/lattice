/** Each version live, with when to pick it, for the top of a lesson's "Pick the version you need" (`<name>.which.tsx`). */

import type { ReactNode } from "react"

export function Which({ rows }: { rows: [part: ReactNode, name: string, when: string][] }) {
  return (
    <div className="kit-which">
      {rows.map(([part, name, when]) => (
        <div key={name}>
          <div>{part}</div>
          <div>
            <b>{name}</b>
            <p>{when}</p>
          </div>
        </div>
      ))}
    </div>
  )
}
