/**
 * Prints a React element as the JSX a person would write, for the kit site's playgrounds (play.tsx): the code under a
 * playground comes from the very element on the stage, so the two cannot disagree. `names` gives each component its
 * name, because a minified bundle has lost them.
 */

import { Children, Fragment, isValidElement, type ReactElement, type ReactNode } from "react"

const WIDTH = 72

function attr([key, value]: [string, unknown]): string {
  if (value === true) return key
  if (typeof value === "string") return `${key}="${value}"`
  if (typeof value === "function") return `${key}={…}`
  return `${key}={${JSON.stringify(value)}}`
}

export function toJsx(node: ReactNode, names: Record<string, unknown>, pad = ""): string {
  const parts = Children.toArray(node).filter((c) => c !== "")
  return parts.map((c) => (isValidElement(c) ? element(c as ReactElement<Record<string, unknown>>, names, pad) : `${pad}${String(c)}`)).join("\n")
}

function element(el: ReactElement<Record<string, unknown>>, names: Record<string, unknown>, pad: string): string {
  const { children, ...rest } = el.props
  if (el.type === Fragment) return toJsx(children as ReactNode, names, pad)
  const name = typeof el.type === "string" ? el.type : Object.keys(names).find((k) => names[k] === el.type)
  if (!name) throw new Error("ui kit playground: name every component it uses")
  const props = Object.entries(rest)
    .filter(([, v]) => v !== undefined && v !== false)
    .map(attr)
  const open = `<${[name, ...props].join(" ")}`
  const inside = toJsx(children as ReactNode, names)
  if (!inside) return `${pad}${open} />`
  const line = `${pad}${open}>${inside.replaceAll("\n", " ")}</${name}>`
  if (!inside.includes("\n") && line.length <= WIDTH) return line
  return `${pad}${open}>\n${toJsx(children as ReactNode, names, `${pad}  `)}\n${pad}</${name}>`
}

/** module → what it exports, by name. */
export type Modules = Record<string, Record<string, unknown>>

/** The whole file a person would write for `node`: an import for each component the JSX names, no more, then the JSX. */
export function toCode(node: ReactNode, from: Modules): string {
  const jsx = toJsx(node, Object.assign({}, ...Object.values(from)))
  const used = new Set([...jsx.matchAll(/<([A-Z]\w*)/g)].map((m) => m[1]))
  const imports = Object.entries(from)
    .map(([module, names]) => [module, Object.keys(names).filter((n) => used.has(n))] as const)
    .filter(([, names]) => names.length > 0)
    .map(([module, names]) => `import { ${names.join(", ")} } from "${module}"`)
  return `${imports.join("\n")}\n\n${jsx}`
}
