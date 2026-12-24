import { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"

const side = (i: number) => (i ? "text-right tabular-nums" : "")
const Row = ({ cells }: { cells: string }) => <TableRow>{cells.split(" ").map((c, i) => <TableCell key={c} className={side(i)}>{c}</TableCell>)}</TableRow>

/** Three columns for the page's picture, so the whole table shows on the narrowest phone. */
export default function TableMade() {
  return (
    <Table>
      <TableCaption>Revenue by region, in millions</TableCaption>
      <TableHeader>
        <TableRow>{["Region", "Q3", "Change"].map((c, i) => <TableHead key={c} className={side(i)}>{c}</TableHead>)}</TableRow>
      </TableHeader>
      <TableBody>{["North 4.6 +12%", "South 3.5 +6%", "West 3.4 +21%"].map((r) => <Row key={r} cells={r} />)}</TableBody>
      <TableFooter>
        <Row cells="Total 11.5 +13%" />
      </TableFooter>
    </Table>
  )
}
