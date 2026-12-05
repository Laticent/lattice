studio: +29
playground: +29
home: +29
getting-started: +29

The Select's scroll arrows now sit over the list (`absolute inset-x-0 top-0|bottom-0 z-10 bg-popover` in
`ui/select.tsx`) instead of in its flow, so the arrow unmounting after a scroll no longer drops every row 24px
under the pointer (flaky shape F10; `stroke-options.spec.ts:14` on Gecko). The 29 gzip bytes are those class
names in the eager `select` chunk.
