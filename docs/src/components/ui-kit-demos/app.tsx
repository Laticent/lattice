/**
 * "See them in an app": one small working app built from nine parts, each with its name on a tag. Pick a tag and the panel
 * says why that part is there and when another would be better. The words are lessons.json's (`app`), and the page's
 * address keeps the pick (`app.html#table`).
 */

import { ChevronRightIcon, EllipsisIcon } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import groups from "./groups.json"
import lessons from "./lessons.json"
import { FileMenu, Files, PageNumbers, Path, Regions, Share, Zone } from "./pieces"

type Lesson = { name: string; line: string; app?: { why: string; else: string } }
const lesson = (id: string) => (lessons as Record<string, Lesson>)[id]
const groupOf = (id: string) => groups.find((g) => g.parts.includes(id)) as (typeof groups)[number]

/** The nine, in the order "Next Part" walks them. */
export const PARTS = ["button", "popover", "dropdown-menu", "breadcrumb", "badge", "tabs", "table", "select", "switch"]

const fromAddress = () => {
  const id = location.hash.slice(1)
  return PARTS.includes(id) ? id : PARTS[0]
}

export function KitApp() {
  const [picked, setPicked] = useState(fromAddress)
  useEffect(() => {
    const follow = () => {
      if (PARTS.includes(location.hash.slice(1))) setPicked(fromAddress())
    }
    addEventListener("hashchange", follow)
    return () => removeEventListener("hashchange", follow)
  }, [])
  const pick = (id: string) => {
    setPicked(id)
    history.replaceState(null, "", `#${id}`)
  }
  /** "Next Part" can pick one that is off the screen or under the panel, so bring it into view. */
  const stepped = useRef(false)
  const next = () => {
    stepped.current = true
    pick(PARTS[(PARTS.indexOf(picked) + 1) % PARTS.length])
  }
  // After the panel has its new words: a panel that changes height mid-scroll makes Safari drop the scroll.
  useEffect(() => {
    if (stepped.current) document.querySelector(`[data-spot="${picked}"]`)?.scrollIntoView({ block: "nearest" })
    stepped.current = false
  }, [picked])
  const spot = (id: string, part: ReactNode, fit = "") => (
    <div data-spot={id} className={`kit-spot g-${groupOf(id).id} ${fit}${picked === id ? " on" : ""}`}>
      <button type="button" className="kit-tag" aria-pressed={picked === id} onClick={() => pick(id)}>
        {lesson(id).name}
      </button>
      {part}
    </div>
  )
  const { name, line, app } = lesson(picked)
  return (
    <div className="kit-app">
      <section className="kit-canvas" aria-label="An app built from the parts">
        <h1>Tap a part. Learn why it is there.</h1>
        <div className="kit-window">
          <div className="kit-row first">
            {spot("breadcrumb", <Path />, "line")}
            <span className="kit-push" />
            {spot(
              "dropdown-menu",
              <FileMenu>
                <Button variant="outline" size="icon" aria-label="More Actions">
                  <EllipsisIcon />
                </Button>
              </FileMenu>
            )}
            {spot("popover", <Share />, "fill")}
            {spot("button", <Button onClick={() => toast("Project saved")}>Save</Button>, "fill")}
          </div>
          <div className="kit-row">
            <h2>Q3 report</h2>
            {spot("badge", <Badge variant="secondary">Draft</Badge>)}
          </div>
          {spot("tabs", <Files />, "line")}
          {spot("table", <Regions />, "wide")}
          <div className="kit-row last">
            {spot("select", <Zone />)}
            {spot("switch", <PageNumbers />)}
          </div>
        </div>
      </section>
      <aside className={`kit-why g-${groupOf(picked).id}`} aria-label="About this part">
        <div className="head" aria-live="polite">
          <p>{groupOf(picked).label}</p>
          <h2>{name}</h2>
          <p>{line}</p>
        </div>
        <div className="body">
          <h3>Why it is here</h3>
          <p>{app?.why}</p>
          <h3>When to use something else</h3>
          <p>{app?.else}</p>
        </div>
        <div className="foot">
          <a className="go" href={`components/${picked}.html`}>
            Learn {name}
          </a>
          <button type="button" className="next" onClick={next}>
            Next Part <ChevronRightIcon aria-hidden="true" />
          </button>
        </div>
      </aside>
    </div>
  )
}
