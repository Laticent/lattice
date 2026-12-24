/** The app page's bundle ("See them in an app"). */
import { Toaster } from "@/components/ui/sonner"
import { KitApp } from "./app"
import { mount } from "./mount"

mount([
  ["app", KitApp],
  ["toaster", Toaster],
])
