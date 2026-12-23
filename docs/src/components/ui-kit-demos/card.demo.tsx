import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

export default function CardDemo() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Q3 review</CardTitle>
        <CardDescription>Edited two hours ago · 18 slides</CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm">
            Share
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <p className="text-sm">Revenue grew 14% on the quarter; the board asks for the margin bridge next.</p>
      </CardContent>
      <CardFooter className="gap-2">
        <Button size="sm">Open</Button>
        <Button size="sm" variant="outline">
          Export PDF
        </Button>
      </CardFooter>
    </Card>
  )
}
