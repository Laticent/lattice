Add a character count to textstats.

- `count(text)` also returns `chars`: the number of characters that are not whitespace, counting
  each character the way a reader sees it. An accented letter or an emoji (including one with a skin
  tone) is one character, however it is encoded.
- Add a command line: `node bin/textstats.js <file>` prints `lines words chars` for the file,
  separated by single spaces, and exits 0. A missing file prints an error to stderr and exits 1.
