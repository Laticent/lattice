import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"

export default function ResizableVerticalDemo() {
  return (
    <ResizablePanelGroup orientation="vertical" className="h-56 w-full max-w-md rounded-lg border" style={{ height: "14rem" }}>
      <ResizablePanel defaultSize="65%" minSize="25%">
        <div className="flex h-full items-center justify-center text-sm">Query</div>
      </ResizablePanel>
      <ResizableHandle withHandle={false} />
      <ResizablePanel defaultSize="35%" minSize="20%">
        <div className="flex h-full items-center justify-center text-sm">Results</div>
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
