import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export default function CardLinkDemo() {
  return (
    <Card asChild className="w-full max-w-sm no-underline transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      <a href="#link">
        <CardHeader>
          <CardTitle>Getting Started</CardTitle>
          <CardDescription>Set up a project in five minutes.</CardDescription>
        </CardHeader>
      </a>
    </Card>
  )
}
