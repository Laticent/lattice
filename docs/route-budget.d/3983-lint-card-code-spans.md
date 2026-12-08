studio: +357

The lint card draws a backticked span in a message as `<code>` instead of printing the backticks
(`inlineCodeRuns` and `messageNode` in `docs/src/lib/editor-diagnostics.js`, set as CodeMirror's
`renderMessage`). The owner read "`@Say` is not a note" with raw backticks on an iPhone (PR 3928). It is
eager because the card is built where the diagnostics are, on every lint pass. Measured by the gate on
PR 3983.
