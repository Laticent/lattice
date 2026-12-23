import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

const rows = [
  { region: "North", q2: "4.1", q3: "4.6", change: "+12%" },
  { region: "South", q2: "3.3", q3: "3.5", change: "+6%" },
  { region: "West", q2: "2.8", q3: "3.4", change: "+21%" },
]

export default function TableDemo() {
  return (
    <Table>
      <TableCaption>Revenue by region, in millions</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Region</TableHead>
          <TableHead className="text-right">Q2</TableHead>
          <TableHead className="text-right">Q3</TableHead>
          <TableHead className="text-right">Change</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.region}>
            <TableCell className="font-medium">{r.region}</TableCell>
            <TableCell className="text-right tabular-nums">{r.q2}</TableCell>
            <TableCell className="text-right tabular-nums">{r.q3}</TableCell>
            <TableCell className="text-right tabular-nums">{r.change}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          <TableCell className="text-right tabular-nums">10.2</TableCell>
          <TableCell className="text-right tabular-nums">11.5</TableCell>
          <TableCell className="text-right tabular-nums">+13%</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  )
}
