import { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"

const rows = [
  { region: "North", q3: "4.6", change: "+12%" },
  { region: "South", q3: "3.5", change: "+6%" },
  { region: "West", q3: "3.4", change: "+21%" },
]

/** Three columns for the page's picture, so the whole table shows on the narrowest phone. */
export default function TableMade() {
  return (
    <Table>
      <TableCaption>Revenue by region, in millions</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Region</TableHead>
          <TableHead className="text-right">Q3</TableHead>
          <TableHead className="text-right">Change</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.region}>
            <TableCell className="font-medium">{r.region}</TableCell>
            <TableCell className="text-right tabular-nums">{r.q3}</TableCell>
            <TableCell className="text-right tabular-nums">{r.change}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          <TableCell className="text-right tabular-nums">11.5</TableCell>
          <TableCell className="text-right tabular-nums">+13%</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  )
}
