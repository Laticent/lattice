import { useEffect } from "react"
import { toast } from "sonner"
import { Toaster } from "@/components/ui/sonner"

/** A toast that stays, for the page's picture. */
export default function SonnerMade() {
  useEffect(() => {
    toast("File deleted", { id: "made", duration: Number.POSITIVE_INFINITY, action: { label: "Undo", onClick: () => {} } })
  }, [])
  return <Toaster position="top-center" />
}
