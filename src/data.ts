export type Label = "Work" | "Personal" | "Finance" | "Travel" | "Updates"

export interface Message {
  id: string
  from: string
  email: string
  subject: string
  preview: string
  body: string
  date: string
  unread: boolean
  starred: boolean
  labels: Label[]
}

export const SAMPLE_MESSAGES: Message[] = [
  {
    id: "m1",
    from: "Priya Raman",
    email: "priya.raman@northwind.io",
    subject: "Q1 roadmap review moved to Thursday",
    preview: "Quick heads-up: we're shifting the roadmap review to Thursday at 10:00 so finance can join.",
    body: "Hi all,\n\nQuick heads-up: we're shifting the roadmap review to Thursday at 10:00 so finance can join. The agenda stays the same, but I've added fifteen minutes at the end for the hiring plan.\n\nPlease have your team's top three bets in the shared doc by Wednesday evening. Keep each one to a paragraph: the problem, the bet, and how we'll know it worked.\n\nThanks,\nPriya",
    date: "2026-12-20T09:42:00",
    unread: true,
    starred: true,
    labels: ["Work"],
  },
  {
    id: "m2",
    from: "Marcus Chen",
    email: "marcus@chen.family",
    subject: "Cabin for New Year's?",
    preview: "Found a place near Lake Tahoe with room for eight. Hot tub, wood stove, ten minutes from the lifts.",
    body: "Hey!\n\nFound a place near Lake Tahoe with room for eight. Hot tub, wood stove, ten minutes from the lifts. It's $210 a night each if we fill it.\n\nThe host is holding it until Monday. Are you and Sam in?\n\nM",
    date: "2026-12-20T08:15:00",
    unread: true,
    starred: false,
    labels: ["Personal", "Travel"],
  },
  {
    id: "m3",
    from: "Ledgerline",
    email: "billing@ledgerline.com",
    subject: "Your December invoice is ready",
    preview: "Invoice INV-20431 for $1,284.00 is due on January 5. Pay online or set up autopay.",
    body: "Hello,\n\nInvoice INV-20431 for $1,284.00 is due on January 5, 2027.\n\nYou can pay online from your account dashboard, or turn on autopay so future invoices are paid on their due date.\n\nQuestions about a charge? Reply to this email and our billing team will get back to you within one business day.\n\nThe Ledgerline team",
    date: "2026-12-19T17:30:00",
    unread: false,
    starred: false,
    labels: ["Finance"],
  },
  {
    id: "m4",
    from: "Elena Vasquez",
    email: "elena.v@northwind.io",
    subject: "Design review notes: onboarding flow",
    preview: "Thanks for walking us through it. Three things came up that I think we should settle before build.",
    body: "Thanks for walking us through it yesterday. Three things came up that I think we should settle before build:\n\n1. The workspace step asks for a name before the user knows what a workspace is. Can we move it after the first project?\n2. The progress bar counts optional steps, so it never reaches 100% for most people.\n3. The empty state on the dashboard still shows placeholder copy.\n\nHappy to pair on any of these this week.\n\nElena",
    date: "2026-12-19T14:05:00",
    unread: true,
    starred: false,
    labels: ["Work"],
  },
  {
    id: "m5",
    from: "SkyBridge Airlines",
    email: "no-reply@skybridge.com",
    subject: "Check-in is open: SFO to JFK, Dec 23",
    preview: "Your flight SB 412 departs at 7:10 AM. Check in now to choose your seat and get your boarding pass.",
    body: "Your trip is almost here.\n\nFlight SB 412, San Francisco (SFO) to New York (JFK)\nDeparts Tuesday, December 23 at 7:10 AM\nConfirmation: K7QZ3P\n\nCheck in now to choose your seat and get your mobile boarding pass. Bag drop closes 45 minutes before departure.",
    date: "2026-12-19T11:20:00",
    unread: false,
    starred: true,
    labels: ["Travel"],
  },
  {
    id: "m6",
    from: "Jordan Blake",
    email: "jordan@blake.studio",
    subject: "Invoice for the brand refresh",
    preview: "Attached is the final invoice for phase two. Net 30, as agreed. It was a pleasure working with you.",
    body: "Hi,\n\nAttached is the final invoice for phase two of the brand refresh. Net 30, as agreed.\n\nThe source files are in the shared drive under /Brand 2027. Let me know if your team needs anything else for the launch.\n\nIt was a pleasure working with you.\n\nJordan",
    date: "2026-12-18T16:48:00",
    unread: false,
    starred: false,
    labels: ["Work", "Finance"],
  },
  {
    id: "m7",
    from: "GitHub",
    email: "notifications@github.com",
    subject: "[northwind/app] PR #1842: Speed up search indexing",
    preview: "Tomás requested your review. 14 files changed, +412 −198. CI is green on the latest push.",
    body: "Tomás Ortega requested your review on PR #1842.\n\nSpeed up search indexing\n14 files changed, +412 −198\n\nThis batches index writes and drops the per-document fsync. Benchmarks on the 2M-document fixture go from 41s to 12s. CI is green on the latest push.",
    date: "2026-12-18T10:02:00",
    unread: true,
    starred: false,
    labels: ["Updates", "Work"],
  },
  {
    id: "m8",
    from: "Mom",
    email: "linda.morgan@mailbox.org",
    subject: "Recipe you asked for",
    preview: "Here's Grandma's cranberry bread. The trick is orange zest and not overmixing. Call me Sunday?",
    body: "Hi sweetheart,\n\nHere's Grandma's cranberry bread. The trick is orange zest and not overmixing: stir until the flour just disappears.\n\n2 cups flour, 1 cup sugar, 1½ tsp baking powder, ½ tsp soda, 1 egg, ¾ cup orange juice, 2 cups cranberries.\n\n350°F for an hour. Call me Sunday?\n\nLove, Mom",
    date: "2026-12-17T19:33:00",
    unread: false,
    starred: true,
    labels: ["Personal"],
  },
  {
    id: "m9",
    from: "Harbor Bank",
    email: "alerts@harborbank.com",
    subject: "Your statement is available",
    preview: "Your checking statement for the period ending December 15 is now available to view online.",
    body: "Your checking statement for the period ending December 15, 2026 is now available.\n\nSign in to online banking to view or download it. For your security, we never include account numbers in email.",
    date: "2026-12-17T07:00:00",
    unread: false,
    starred: false,
    labels: ["Finance"],
  },
  {
    id: "m10",
    from: "Aisha Okafor",
    email: "aisha.okafor@northwind.io",
    subject: "Offsite venue shortlist",
    preview: "I narrowed it to three: a winery in Sonoma, a lodge in Big Sur, and a converted mill in Petaluma.",
    body: "Hi team,\n\nI narrowed the offsite venues to three:\n\n• A winery in Sonoma: best food, smallest meeting room.\n• A lodge in Big Sur: stunning, but two hours from the airport.\n• A converted mill in Petaluma: cheapest, great breakout spaces.\n\nVote in the poll by Friday and I'll book the winner.\n\nAisha",
    date: "2026-12-16T15:12:00",
    unread: false,
    starred: false,
    labels: ["Work", "Travel"],
  },
  {
    id: "m11",
    from: "Figma",
    email: "updates@figma.com",
    subject: "What's new: variables in prototypes",
    preview: "You can now use variables to drive prototype logic. Plus: faster file loading and new export options.",
    body: "This month in Figma:\n\n• Variables in prototypes: drive conditional logic without duplicating frames.\n• Faster loading for large files.\n• Export selected layers as a single PDF.\n\nRead the full release notes on our blog.",
    date: "2026-12-16T09:00:00",
    unread: false,
    starred: false,
    labels: ["Updates"],
  },
  {
    id: "m12",
    from: "Sam Morgan",
    email: "sam.morgan@mailbox.org",
    subject: "Dinner Friday",
    preview: "Booked the Thai place on Valencia for 7:30. Ana and Theo are coming too. Can you grab wine?",
    body: "Booked the Thai place on Valencia for 7:30. Ana and Theo are coming too.\n\nCan you grab a bottle of wine on the way? Something white, nothing too sweet.\n\nx",
    date: "2026-12-15T18:21:00",
    unread: false,
    starred: false,
    labels: ["Personal"],
  },
  {
    id: "m13",
    from: "Tomás Ortega",
    email: "tomas@northwind.io",
    subject: "Re: On-call handoff",
    preview: "All quiet overnight. One alert on the queue depth at 3am, auto-resolved in four minutes.",
    body: "All quiet overnight. One alert on queue depth at 3:04 AM; it auto-resolved in four minutes and I've linked the graph in the incident channel.\n\nThe runbook for the billing worker is out of date. I'll fix it today.\n\nYou're up next week. Enjoy the break!\n\nTomás",
    date: "2026-12-15T08:47:00",
    unread: false,
    starred: false,
    labels: ["Work"],
  },
  {
    id: "m14",
    from: "City Library",
    email: "holds@citylibrary.org",
    subject: "Your hold is ready for pickup",
    preview: "“The Overstory” is waiting for you at the Mission branch. We'll keep it for seven days.",
    body: "Good news! “The Overstory” by Richard Powers is ready for pickup at the Mission branch.\n\nWe'll hold it for you until December 21. Bring your library card or show it in the app.",
    date: "2026-12-14T12:30:00",
    unread: true,
    starred: false,
    labels: ["Personal"],
  },
  {
    id: "m15",
    from: "Northwind People Team",
    email: "people@northwind.io",
    subject: "Holiday schedule and office closure",
    preview: "The office is closed Dec 24 through Jan 1. Support rotation and payroll dates are inside.",
    body: "Hi everyone,\n\nThe office is closed from December 24 through January 1. Support keeps its usual weekend rotation; check the on-call calendar for your dates.\n\nPayroll runs early, on December 22. Expense reports submitted after December 18 are paid in January.\n\nWishing you a restful break,\nThe People Team",
    date: "2026-12-13T10:00:00",
    unread: false,
    starred: false,
    labels: ["Work", "Updates"],
  },
]

export const ME = { name: "Alex Morgan", email: "alex@northwind.io" }

const TODAY = new Date("2026-12-20T12:00:00")

/** "9:42 AM" today, "Yesterday", "Dec 17" otherwise. */
export function shortDate(iso: string): string {
  const d = new Date(iso)
  const days = Math.floor((TODAY.setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days <= 0) return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  if (days === 1) return "Yesterday"
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

export function longDate(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()
}
