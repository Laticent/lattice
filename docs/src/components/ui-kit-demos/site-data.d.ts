/** Data the kit site's build hands its bundles (tools/build-ui-kit-demos.mjs). */
declare module "kit:palettes" {
  /** Every palette a reader can pick, in menu order: its name and its six category colors. */
  const palettes: { name: string; colors: string[] }[]
  export default palettes
}
