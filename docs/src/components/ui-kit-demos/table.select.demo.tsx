import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

const ORDERS = [
  { id: "1042", customer: "Northwind", state: "Paid", total: "$420.00" },
  { id: "1041", customer: "Contoso", state: "Pending", total: "$1,180.00" },
  { id: "1040", customer: "Fabrikam", state: "Overdue", total: "$96.50" },
]

export default function TableSelectDemo() {
  const [picked, setPicked] = useState<string[]>(["1041"])
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>
            <span className="sr-only">Select</span>
          </TableHead>
          <TableHead>Order</TableHead>
          <TableHead>Customer</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Total</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ORDERS.map((o) => (
          <TableRow key={o.id} data-state={picked.includes(o.id) ? "selected" : undefined}>
            <TableCell>
              <Checkbox
                aria-label={`Select order ${o.id}`}
                checked={picked.includes(o.id)}
                onCheckedChange={(v) => setPicked((s) => (v === true ? [...s, o.id] : s.filter((x) => x !== o.id)))}
              />
            </TableCell>
            <TableCell className="tabular-nums">{o.id}</TableCell>
            <TableCell>{o.customer}</TableCell>
            <TableCell>
              <Badge variant={o.state === "Overdue" ? "destructive" : o.state === "Paid" ? "secondary" : "outline"}>{o.state}</Badge>
            </TableCell>
            <TableCell className="text-right tabular-nums">{o.total}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
