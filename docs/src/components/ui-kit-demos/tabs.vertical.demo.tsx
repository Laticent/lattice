import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

export default function TabsVerticalDemo() {
  return (
    <Tabs orientation="vertical" defaultValue="web" className="w-full max-w-md gap-4">
      <TabsList>
        <TabsTrigger value="web">Web</TabsTrigger>
        <TabsTrigger value="ios">iOS</TabsTrigger>
        <TabsTrigger value="android">Android</TabsTrigger>
      </TabsList>
      <TabsContent value="web" className="text-sm">
        Works in every current browser.
      </TabsContent>
      <TabsContent value="ios" className="text-sm">
        Needs iOS 17 or later.
      </TabsContent>
      <TabsContent value="android" className="text-sm">
        Needs Android 12 or later.
      </TabsContent>
    </Tabs>
  )
}
