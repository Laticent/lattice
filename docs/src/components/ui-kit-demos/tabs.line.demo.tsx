import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

export default function TabsLineDemo() {
  return (
    <Tabs defaultValue="overview" className="w-full max-w-md">
      <TabsList variant="line">
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="activity">Activity</TabsTrigger>
        <TabsTrigger value="audit" disabled>
          Audit log
        </TabsTrigger>
      </TabsList>
      <TabsContent value="overview" className="pt-3 text-sm">
        Four people, two open projects.
      </TabsContent>
      <TabsContent value="activity" className="pt-3 text-sm">
        Last change: today at 9:12.
      </TabsContent>
    </Tabs>
  )
}
