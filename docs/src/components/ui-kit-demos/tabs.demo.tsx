import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

export default function TabsDemo() {
  return (
    <Tabs defaultValue="files" className="w-full max-w-md">
      <TabsList>
        <TabsTrigger value="files">Files</TabsTrigger>
        <TabsTrigger value="notes">Notes</TabsTrigger>
        <TabsTrigger value="activity">Activity</TabsTrigger>
      </TabsList>
      <TabsContent value="files" className="pt-3 text-sm">
        18 files in 3 folders. Arrow keys move between the tabs.
      </TabsContent>
      <TabsContent value="notes" className="pt-3 text-sm">
        Notes your team left on this project.
      </TabsContent>
      <TabsContent value="activity" className="pt-3 text-sm">
        Every change, newest first.
      </TabsContent>
    </Tabs>
  )
}
