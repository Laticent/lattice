/** The home page's tiles for Read and Arrange (groups.json). */

import { type ComponentType, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Container } from "@/components/ui/container"
import { Grid } from "@/components/ui/grid"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { Stack } from "@/components/ui/stack"
import { TitleRuns } from "@/components/ui/title-runs"
import { Files, Regions } from "./pieces"

export const block = "block rounded-sm bg-primary"

function More() {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="grid w-full max-w-60 gap-2 text-sm">
      <CollapsibleTrigger asChild>
        <Button variant="outline" size="sm" className="justify-self-start">
          {open ? "Hide" : "Show"} 3 files
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-1">
        <span>Cover</span>
        <span>Summary</span>
        <span>Notes</span>
      </CollapsibleContent>
    </Collapsible>
  )
}

export const cells = (n: number) => Array.from({ length: n }, (_, i) => i)

export const READ_ARRANGE: Record<string, ComponentType> = {
  table: Regions,
  card: () => (
    <Card className="w-full max-w-60 gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle>Q3 report</CardTitle>
        <CardDescription>Edited two hours ago</CardDescription>
      </CardHeader>
      <CardContent className="px-4 text-sm">Revenue grew 14%.</CardContent>
    </Card>
  ),
  badge: () => (
    <div className="flex flex-wrap gap-2">
      <Badge>New</Badge>
      <Badge variant="secondary">Draft</Badge>
      <Badge variant="outline">Shared</Badge>
    </div>
  ),
  collapsible: More,
  kbd: () => (
    <KbdGroup>
      <Kbd>Ctrl</Kbd>
      <Kbd>K</Kbd>
    </KbdGroup>
  ),
  separator: () => (
    <div className="grid w-full max-w-40 gap-2 text-sm">
      Profile
      <Separator />
      Mail
    </div>
  ),
  "title-runs": () => (
    <span className="text-lg text-heading">
      <TitleRuns runs={[{ t: "Revenue grew " }, { t: "14%", m: ["mark"] }]} />
    </span>
  ),
  stack: () => (
    <Stack gap="2" className="w-40">
      {cells(3).map((i) => (
        <span key={i} className={`${block} h-6`} />
      ))}
    </Stack>
  ),
  grid: () => (
    <Grid cols={3} gap="2" className="w-48">
      {cells(6).map((i) => (
        <span key={i} className={`${block} h-9`} />
      ))}
    </Grid>
  ),
  container: () => (
    <div className="w-full max-w-60 rounded-md border border-dashed">
      <Container size="sm">
        <span className={`${block} h-20 rounded-none`} />
      </Container>
    </div>
  ),
  resizable: () => (
    <ResizablePanelGroup orientation="horizontal" className="w-full max-w-60 rounded-lg border text-sm" style={{ height: "7rem" }}>
      <ResizablePanel defaultSize="40%" minSize="25%">
        <div className="grid h-full place-items-center">Files</div>
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel defaultSize="60%" minSize="25%">
        <div className="grid h-full place-items-center">Page</div>
      </ResizablePanel>
    </ResizablePanelGroup>
  ),
  "scroll-area": () => (
    <ScrollArea className="h-28 w-full max-w-48 rounded-md border">
      <div className="grid p-1">
        {["January", "February", "March", "April", "May", "June", "July", "August"].map((m) => (
          <Button key={m} variant="ghost" size="sm" className="justify-start">
            {m}
          </Button>
        ))}
      </div>
    </ScrollArea>
  ),
}
