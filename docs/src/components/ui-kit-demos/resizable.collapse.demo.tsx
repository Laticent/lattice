import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"

export default function ResizableCollapseDemo() {
  return (
    <ResizablePanelGroup orientation="horizontal" className="w-full max-w-lg rounded-lg border" style={{ height: "12rem" }}>
      <ResizablePanel collapsible collapsedSize={40} minSize={110} defaultSize={150} className="bg-muted">
        <div className="flex h-full items-center justify-center overflow-hidden text-sm">Files</div>
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel minSize="40%">
        <div className="flex h-full items-center justify-center text-sm">Preview</div>
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
