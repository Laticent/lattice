// ai-cost.ts — the token and price estimate, split from architect.ts: the shell shows a fix's cost estimate
// without loading the model layer (#3644).
import type { ORPrice } from './architect';

export const estTokens = (text: string) => Math.ceil((text || '').length / 4);

/** Estimate a cloud call's USD cost: prompt tokens × in-price + an output ceiling ×
 *  out-price. `extraTokens` folds in an attached reference doc's contribution (#640)
 *  so the pre-send guard and readout include the doc the user pays for. */
export function estimateUsd(promptText: string, price: ORPrice | null, maxOut = 4096, extraTokens = 0, extraUsd = 0): number | null {
	if (!price || price.promptPerM == null || price.completionPerM == null) return null;
	const usd = ((estTokens(promptText) + extraTokens) / 1e6) * price.promptPerM + (maxOut / 1e6) * price.completionPerM + extraUsd;
	return Number.isFinite(usd) ? usd : null; // a NaN would compare false against the cap and wave the call through
}
