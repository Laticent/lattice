/** Count the lines and words in a text. */
export function count(text) {
  const lines = text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
  const words = text.split(/\s+/).filter(Boolean).length;
  return { lines, words };
}
