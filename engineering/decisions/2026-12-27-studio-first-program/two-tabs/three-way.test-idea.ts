// The doubling in #4618 without a browser: both sides hold the same edit, and one side has another. Expected 1 of each word.
import { threeWayText } from '../../../../docs/src/lib/vault/deck-doc';

const base = '# One.\n\nText\n\n## Two\n';
const ours = base.replace('One.', 'One. TABONE');
const theirs = ours.replace('Two', 'Two TABTWO');
const merged = threeWayText(base, ours, theirs);
console.log(['TABONE', 'TABTWO'].map((w) => `${w}: ${merged.split(w).length - 1}`).join(', '));
