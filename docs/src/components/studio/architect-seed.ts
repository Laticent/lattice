// architect-seed.ts — the AI status a surface paints on its first frame, split from architect.ts so the shell can
// seed it at startup without loading the model layer (fuse.js, the reference docs, the AI helpers; #3644).
import { readChatSelection } from '../../lib/model-selection.js';
import { providerKeyState } from '../../lib/openrouter-key.js';
import type { ArchitectStatus, ChatReadiness, CloudProvider } from './architect';

/** The stored chat selection as a readiness, before the model module has said whether it can answer. */
export function seedReadiness(): ChatReadiness {
	const s = readChatSelection();
	if (!s.provider) return { state: 'unset', source: 'cloud', provider: '', model: '' };
	// What storage can already tell, synchronously: a cloud provider with no stored key needs one;
	// a stored key is open or still opening. An on-device model's readiness needs the model module.
	const k = s.source === 'cloud' ? providerKeyState(s.provider) : null;
	const state: ChatReadiness['state'] = k === 'none' ? 'needs-key' : k === 'ready' || k === 'rejected' ? 'ready' : 'warming';
	return { state, source: s.source, provider: s.provider, model: s.model };
}
/** The status a surface paints on its first frame: the stored selection, readiness pending. */
export function seedStatus(): ArchitectStatus {
	if (typeof window === 'undefined') return FLOOR_STATUS;
	const r = seedReadiness();
	return { ...FLOOR_STATUS, readiness: r, modelId: r.model || null, provider: (r.source === 'cloud' && r.provider ? r.provider : 'openrouter') as CloudProvider };
}

export const FLOOR_STATUS: ArchitectStatus = {
	ready: false, generation: 'floor', modelName: null, modelId: null, remaining: null, usage: null, limit: null,
	usageMonthly: null, limitReset: null, wallet: null, price: null, keySettingsUrl: null,
	promptApi: 'unknown', webgpu: false, webllmReady: false, universalReady: false, openRouterReady: false, openRouterKeyInvalid: false, provider: 'openrouter',
};
