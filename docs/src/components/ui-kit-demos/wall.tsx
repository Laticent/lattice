/**
 * The kit site's home page: every UI component, small and working, by name (`WALL`), and the six little pictures on the
 * group tiles (`CHIPS`). Each is a real part from components/ui, never a drawing of one.
 */

import type { ComponentType } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Grid } from "@/components/ui/grid"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Files } from "./pieces"
import { MOVE_OPEN } from "./wall.move-open"
import { PRESS_FILL } from "./wall.press-fill"
import { block, cells, READ_ARRANGE } from "./wall.read-arrange"

export const WALL: Record<string, ComponentType> = { ...PRESS_FILL, ...MOVE_OPEN, ...READ_ARRANGE }

/** One small picture per group (groups.json), for the tiles at the top of the page. Shown, never pressed. */
export const CHIPS: Record<string, ComponentType> = {
  press: () => <Button>Save</Button>,
  fill: () => <Switch defaultChecked aria-label="On" />,
  move: () => (
    <Tabs defaultValue="files">
      <TabsList>
        <TabsTrigger value="files">Files</TabsTrigger>
        <TabsTrigger value="notes">Notes</TabsTrigger>
      </TabsList>
    </Tabs>
  ),
  top: () => <span className="rounded-md border bg-popover px-3 py-2 text-sm font-medium text-heading shadow-lg">Project saved</span>,
  read: () => <Badge>New</Badge>,
  arrange: () => (
    <Grid cols={3} gap="1" className="w-16">
      {cells(6).map((i) => (
        <span key={i} className={`${block} h-3.5 rounded-xs`} />
      ))}
    </Grid>
  ),
}
