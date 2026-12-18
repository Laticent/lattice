---
"@laticent/lattice": patch
"@laticent/segno-languages": patch
---
Decks now parse as markdown-it 14.3.4 reads them, so a table full of short rows can no longer blow a small deck up to millions of cells, nor repeated long reference links up to a huge page.

markdown-it 14.3.4 changed four things the engine and the deck model now share. The table cell budget covers the whole document (100,000 autocompleted empty cells), not one table, so a later table ends early once an earlier one has spent it; a row wider than its header no longer earns credit. A reference link or image now spends its href and title length from one budget per document (at least 100,000 characters), and one that would overspend renders as text. Whitespace inside an HTML tag is now only space, tab and line ending, so a vertical tab, form feed or U+00A0 no longer makes a tag.

`@laticent/segno-languages/markdown` ports all four. A deck whose tables run the cell budget out re-parses in full on an edit, because an earlier slide's tables then decide where a later slide's table ends. `InlineParser.parse` takes an optional `ReferenceBudget`, which a caller that reads every leaf in order passes. `TABLE_CELL_BUDGET` is exported, and `DeckModelOptions.tableCellBudget` starts a parse from a budget the caller's env already holds. The CLI's live-HTML warning and strip read a tag the same way.
