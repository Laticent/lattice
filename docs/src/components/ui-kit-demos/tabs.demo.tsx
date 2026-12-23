import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

export default function TabsDemo() {
  return (
    <Tabs defaultValue="slides" className="w-full max-w-md">
      <TabsList>
        <TabsTrigger value="slides">Slides</TabsTrigger>
        <TabsTrigger value="notes">Notes</TabsTrigger>
        <TabsTrigger value="outline">Outline</TabsTrigger>
      </TabsList>
      <TabsContent value="slides" className="pt-3 text-sm">
        18 slides, 3 sections. Arrow keys move between the tabs.
      </TabsContent>
      <TabsContent value="notes" className="pt-3 text-sm">
        Speaker notes for every slide, as you will read them.
      </TabsContent>
      <TabsContent value="outline" className="pt-3 text-sm">
        The deck's argument, one line per slide.
      </TabsContent>
    </Tabs>
  )
}
