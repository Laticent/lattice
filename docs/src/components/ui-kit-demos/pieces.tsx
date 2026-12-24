/** The live examples both the home page (wall.tsx) and the app page (app.tsx) show, in a file of their own so the app page loads no more than it uses. */

import { useId } from "react"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

export const FIELD = "grid w-full max-w-60 gap-2"

/** The example's links go nowhere: this page is the only one there is. */
const stay = (e: React.MouseEvent) => e.preventDefault()

export function Zone() {
  const id = useId()
  return (
    <div className={FIELD}>
      <Label htmlFor={id}>Time zone</Label>
      <Select defaultValue="rome">
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {["Auckland", "Cairo", "Denver", "Lima", "London", "Mumbai", "Rome", "Tokyo"].map((city) => (
            <SelectItem key={city} value={city.toLowerCase()}>
              {city}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function PageNumbers() {
  const id = useId()
  return (
    <div className="flex items-center gap-3">
      <Switch id={id} defaultChecked />
      <Label htmlFor={id}>Page numbers</Label>
    </div>
  )
}

export function Files() {
  return (
    <Tabs defaultValue="files">
      <TabsList>
        <TabsTrigger value="files">Files</TabsTrigger>
        <TabsTrigger value="notes">Notes</TabsTrigger>
        <TabsTrigger value="activity">Activity</TabsTrigger>
      </TabsList>
      <TabsContent value="files" className="pt-2 text-sm">18 files</TabsContent>
      <TabsContent value="notes" className="pt-2 text-sm">2 notes</TabsContent>
      <TabsContent value="activity" className="pt-2 text-sm">Edited today</TabsContent>
    </Tabs>
  )
}

export function FileMenu({ children }: { children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Rename</DropdownMenuItem>
        <DropdownMenuItem>Duplicate</DropdownMenuItem>
        <DropdownMenuItem>Move</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Path() {
  return (
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink href="#main" onClick={stay}>Projects</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbLink href="#main" onClick={stay}>Finance</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>Q3 report</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}

export function Share() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">Share</Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 text-sm" aria-label="Share">
        Anyone with the link can view this project.
      </PopoverContent>
    </Popover>
  )
}

export function Regions() {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Region</TableHead>
          <TableHead className="text-right">Q2</TableHead>
          <TableHead className="text-right">Q3</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[["North", "4.1", "4.6"], ["South", "3.3", "3.5"], ["West", "2.8", "3.4"]].map(([region, q2, q3]) => (
          <TableRow key={region}>
            <TableCell className="font-medium">{region}</TableCell>
            <TableCell className="text-right tabular-nums">{q2}</TableCell>
            <TableCell className="text-right tabular-nums">{q3}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
