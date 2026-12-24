/** The home page's bundle: the wall of live parts, the group tiles' pictures, and the toaster they speak through. */
import { Toaster } from "@/components/ui/sonner"
import { mount } from "./mount"
import { CHIPS, WALL } from "./wall"

mount([
  ...Object.entries(CHIPS).map(([id, Chip]): [string, typeof Chip] => [`chip:${id}`, Chip]),
  ...Object.entries(WALL).map(([name, Mini]): [string, typeof Mini] => [`wall:${name}`, Mini]),
  ["toaster", Toaster],
])
