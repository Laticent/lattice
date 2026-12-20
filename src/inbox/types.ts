export type Filter = "all" | "unread" | "starred"
export type Density = "comfortable" | "compact"

export interface Settings {
  density: Density
  notifications: boolean
  signature: string
}

export type MessageAction = "archive" | "toggle-unread" | "toggle-star" | "delete"
